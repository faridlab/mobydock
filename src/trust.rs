//! May a path be believed? The commands of a settings file run as the program, and a service runs
//! the program it names. Whoever can write such a path, or move another file into its place,
//! controls what is run.
//!
//! The rule is that of `sshd` for its files: the file and every folder above it belong to the user
//! of the program or to root, and neither the group nor others can write them. A shared folder such
//! as `/tmp` gets no exception, wherever it is on the way.

use std::collections::VecDeque;
use std::ffi::OsString;
use std::io;
use std::os::unix::fs::{MetadataExt as _, PermissionsExt as _};
use std::path::{Component, Path, PathBuf};

use thiserror::Error;

/// The most links that are followed on one path, as the system itself does.
const HOPS: usize = 40;

/// Why a path is not believed. The texts speak of a settings file, the one that meets them most.
#[derive(Debug, Error)]
pub enum TrustError {
    /// It cannot be looked at.
    #[error("cannot use {path}: {source}")]
    File {
        /// The file or folder.
        path: PathBuf,
        /// What went wrong.
        source: std::io::Error,
    },
    /// Another user can change it.
    #[error(
        "{path} belongs to another user (number {owner}); a settings file and the folders above it \
         must be yours or root's, because its commands run as you"
    )]
    Owner {
        /// The file or folder.
        path: PathBuf,
        /// Who owns it.
        owner: u32,
    },
    /// The group or everybody can write it.
    #[error(
        "group or others can write {path} (rights {mode:o}), and the commands of a settings file \
         run as you; take that away: chmod go-w {path}"
    )]
    Writable {
        /// The file or folder.
        path: PathBuf,
        /// Its rights.
        mode: u32,
    },
    /// A folder that every user writes in.
    #[error(
        "{0} is a folder that others write in too, such as /tmp; keep the stack somewhere that is \
         only yours"
    )]
    Shared(PathBuf),
    /// A link or a file stands where a folder was, or the other way round.
    #[error("{0} is not what it was: a link or another kind of file is in its place")]
    Kind(PathBuf),
}

/// What the system says about one name, without following it when it is a link.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    /// The number of its user.
    pub owner: u32,
    /// The number of its group.
    pub group: u32,
    /// Its rights.
    pub mode: u32,
    /// What it is.
    pub kind: Kind,
}

/// What a name stands for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    /// A folder.
    Folder,
    /// A file, or anything else that is not a folder or a link.
    File,
    /// A link, and where it points.
    Link(PathBuf),
}

/// Who may be able to change a path.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Keeper {
    /// The user; root always may.
    pub user: u32,
    /// A group that may write it too, because its members can do all that the user can anyway.
    pub group: Option<u32>,
}

/// Looks at one name, as [`Entry`] describes it.
///
/// # Errors
/// When the system cannot say.
pub fn entry(path: &Path) -> io::Result<Entry> {
    let metadata = std::fs::symlink_metadata(path)?;
    let kind = if metadata.is_symlink() {
        Kind::Link(std::fs::read_link(path)?)
    } else if metadata.is_dir() {
        Kind::Folder
    } else {
        Kind::File
    };
    Ok(Entry {
        owner: metadata.uid(),
        group: metadata.gid(),
        mode: metadata.permissions().mode() & 0o7777,
        kind,
    })
}

/// Refuses a path that somebody besides the keeper could change: every folder from the top to it,
/// and, for every link on the way, the same for where it leads. A name that is not there ends the
/// look: only who can write the folder above it could make it.
///
/// # Errors
/// The first thing on the way that is not safe, or cannot be looked at.
pub fn kept(
    path: &Path,
    keeper: Keeper,
    look: impl Fn(&Path) -> io::Result<Entry>,
) -> Result<(), TrustError> {
    let names = |path: &Path| -> VecDeque<OsString> {
        path.components()
            .filter(|part| matches!(part, Component::Normal(_) | Component::ParentDir))
            .map(|part| part.as_os_str().to_owned())
            .collect()
    };
    let at = |path: &Path| {
        let path = path.to_owned();
        move |source| TrustError::File { path, source }
    };
    let mut seen = PathBuf::from("/");
    let top = look(&seen).map_err(at(&seen))?;
    safe(&seen, &top, keeper)?;
    let mut ahead = names(path);
    let mut links = 0;
    while let Some(name) = ahead.pop_front() {
        if name == ".." {
            seen.pop();
            continue;
        }
        let next = seen.join(name);
        let found = match look(&next) {
            Ok(found) => found,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(at(&next)(error)),
        };
        if let Kind::Link(target) = found.kind {
            links += 1;
            if links > HOPS {
                return Err(TrustError::Kind(next));
            }
            if target.is_absolute() {
                seen = PathBuf::from("/");
            }
            let mut through = names(&target);
            through.append(&mut ahead);
            ahead = through;
        } else {
            safe(&next, &found, keeper)?;
            seen = next;
        }
    }
    Ok(())
}

/// Refuses a settings file that somebody else could change. `file` is its full path, with no link
/// among its folders; the file itself may be a link, and then what it leads to is looked at too.
///
/// # Errors
/// The first thing on the way that is not safe.
pub fn settings_file(file: &Path) -> Result<(), TrustError> {
    check(file, rustix::process::geteuid().as_raw(), None)
}

/// `top` is the highest folder that is looked at; `None` goes up to the root.
fn check(file: &Path, user: u32, top: Option<&Path>) -> Result<(), TrustError> {
    let at = |path: &Path| {
        let path = path.to_owned();
        move |source| TrustError::File { path, source }
    };
    let keeper = Keeper { user, group: None };
    let mut file = file.to_owned();
    for _ in 0..HOPS {
        let Some(folder) = file.parent() else {
            return Err(TrustError::Kind(file));
        };
        for folder in folder.ancestors() {
            let metadata = std::fs::symlink_metadata(folder).map_err(at(folder))?;
            if !metadata.is_dir() {
                return Err(TrustError::Kind(folder.to_owned()));
            }
            safe(folder, &entry(folder).map_err(at(folder))?, keeper)?;
            if top == Some(folder) {
                break;
            }
        }
        let metadata = std::fs::symlink_metadata(&file).map_err(at(&file))?;
        if !metadata.is_symlink() {
            if !metadata.is_file() {
                return Err(TrustError::Kind(file));
            }
            return safe(&file, &entry(&file).map_err(at(&file))?, keeper);
        }
        // The link is in a folder that was just found safe. Where it leads is looked at the same way.
        let target = folder.join(std::fs::read_link(&file).map_err(at(&file))?);
        let (Some(parent), Some(name)) = (target.parent(), target.file_name()) else {
            return Err(TrustError::Kind(file));
        };
        file = parent.canonicalize().map_err(at(parent))?.join(name);
    }
    Err(TrustError::Kind(file))
}

fn safe(path: &Path, found: &Entry, keeper: Keeper) -> Result<(), TrustError> {
    let owner = found.owner;
    if owner != keeper.user && owner != 0 {
        return Err(TrustError::Owner {
            path: path.to_owned(),
            owner,
        });
    }
    let by_group = found.mode & 0o020 != 0 && keeper.group != Some(found.group);
    if !by_group && found.mode & 0o002 == 0 {
        Ok(())
    } else if found.kind == Kind::Folder && found.mode & 0o1000 != 0 {
        Err(TrustError::Shared(path.to_owned()))
    } else {
        Err(TrustError::Writable {
            path: path.to_owned(),
            mode: found.mode,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::fs::Permissions;
    use std::os::unix::fs::symlink;

    use super::*;

    /// A stack in a folder of its own, `top/shop/orcargo.yaml`, removed at the end.
    struct Folders {
        top: PathBuf,
        shop: PathBuf,
        file: PathBuf,
    }

    impl Folders {
        fn new(name: &str) -> Self {
            let top =
                std::env::temp_dir().join(format!("orcargo-trust-{}-{name}", std::process::id()));
            std::fs::create_dir_all(top.join("shop")).unwrap();
            let top = top.canonicalize().unwrap();
            let shop = top.join("shop");
            let file = shop.join("orcargo.yaml");
            std::fs::write(&file, "version: 1\n").unwrap();
            for (path, mode) in [(&top, 0o755), (&shop, 0o755), (&file, 0o644)] {
                allow(path, mode);
            }
            Self { top, shop, file }
        }

        /// As the user of this test, up to `top`: the folders above are those of the system.
        fn check(&self) -> Result<(), TrustError> {
            check(
                &self.file,
                rustix::process::geteuid().as_raw(),
                Some(&self.top),
            )
        }
    }

    impl Drop for Folders {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.top).unwrap();
        }
    }

    fn allow(path: &Path, mode: u32) {
        std::fs::set_permissions(path, Permissions::from_mode(mode)).unwrap();
    }

    #[test]
    fn what_only_its_owner_can_write_is_believed() {
        let stack = Folders::new("good");
        stack.check().unwrap();
        allow(&stack.file, 0o600);
        allow(&stack.shop, 0o700);
        stack.check().unwrap();
    }

    #[test]
    fn a_file_or_folder_that_group_or_others_can_write_is_refused() {
        let stack = Folders::new("writable");
        for (path, good) in [
            (&stack.file, 0o644),
            (&stack.shop, 0o755),
            (&stack.top, 0o755),
        ] {
            for extra in [0o020, 0o002] {
                allow(path, good | extra);
                let error = stack.check().unwrap_err();
                assert!(matches!(error, TrustError::Writable { .. }), "{error}");
                assert!(error.to_string().contains("chmod go-w"), "{error}");
            }
            allow(path, good);
        }
        stack.check().unwrap();
    }

    #[test]
    fn a_shared_folder_is_refused_at_every_height() {
        let stack = Folders::new("shared");
        for path in [&stack.shop, &stack.top] {
            allow(path, 0o1777);
            let error = stack.check().unwrap_err();
            assert!(
                matches!(&error, TrustError::Shared(at) if at == path),
                "{error}"
            );
            allow(path, 0o755);
        }
    }

    #[test]
    fn a_file_of_another_user_is_refused_and_one_of_root_is_not() {
        let stack = Folders::new("owner");
        let other = rustix::process::geteuid().as_raw() + 1;
        let error = check(&stack.file, other, Some(&stack.top)).unwrap_err();
        // For root, the folders of this test are those of another user all the same.
        if rustix::process::geteuid().as_raw() != 0 {
            assert!(matches!(error, TrustError::Owner { .. }), "{error}");
        }
        // A file of the system, all the way up, asked for by a user who does not own it.
        let hosts = Path::new("/etc/hosts").canonicalize().unwrap();
        check(&hosts, other, None).unwrap();
    }

    #[test]
    fn a_link_is_followed_and_what_it_leads_to_must_be_safe() {
        let stack = Folders::new("link");
        let kept = stack.top.join("kept");
        std::fs::create_dir(&kept).unwrap();
        allow(&kept, 0o755);
        std::fs::rename(&stack.file, kept.join("real.yaml")).unwrap();
        symlink("../kept/real.yaml", &stack.file).unwrap();
        stack.check().unwrap();
        allow(&kept, 0o775);
        let error = stack.check().unwrap_err();
        assert!(matches!(error, TrustError::Writable { .. }), "{error}");
        allow(&kept, 0o755);
        std::fs::remove_file(&stack.file).unwrap();
        symlink("orcargo.yaml", &stack.file).unwrap();
        assert!(matches!(stack.check(), Err(TrustError::Kind(_))), "a loop");
    }

    #[test]
    fn a_folder_that_became_a_link_is_refused() {
        let stack = Folders::new("moved");
        std::fs::rename(&stack.shop, stack.top.join("elsewhere")).unwrap();
        symlink("elsewhere", &stack.shop).unwrap();
        assert!(matches!(stack.check(), Err(TrustError::Kind(_))));
    }
}
