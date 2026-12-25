//! Where the data folder is, and who may use it.

use std::ffi::OsString;
use std::fs::{DirBuilder, OpenOptions, Permissions};
use std::io::ErrorKind;
use std::os::unix::fs::{DirBuilderExt as _, OpenOptionsExt as _, PermissionsExt as _};
use std::path::{Path, PathBuf};

use super::StoreError;

/// The variable that names another data folder.
pub const FOLDER_VARIABLE: &str = "ORCARGO_DATA";

/// The data folder: the one asked for; else `/var/lib/orcargo` for root on Linux; else
/// `.local/share/orcargo` in the home folder.
///
/// # Errors
/// When there is no home folder to use, or the asked folder cannot be made a full path.
pub fn data_folder(
    asked: Option<OsString>,
    root_on_linux: bool,
    home: Option<PathBuf>,
) -> Result<PathBuf, StoreError> {
    if let Some(asked) = asked.filter(|asked| !asked.is_empty()) {
        return std::path::absolute(&asked).map_err(|source| StoreError::File {
            path: asked.into(),
            source,
        });
    }
    if root_on_linux {
        return Ok("/var/lib/orcargo".into());
    }
    home.filter(|home| home.is_absolute())
        .map(|home| home.join(".local/share/orcargo"))
        .ok_or(StoreError::NoHome)
}

/// The data folder of this program, as [`data_folder`] decides.
///
/// # Errors
/// As [`data_folder`].
pub fn data_folder_here() -> Result<PathBuf, StoreError> {
    data_folder(
        std::env::var_os(FOLDER_VARIABLE),
        cfg!(target_os = "linux") && rustix::process::geteuid().is_root(),
        std::env::home_dir(),
    )
}

pub(super) fn at(path: &Path) -> impl FnOnce(std::io::Error) -> StoreError + '_ {
    move |source| StoreError::File {
        path: path.to_owned(),
        source,
    }
}

/// Whether the folder is there, and only its owner can use it.
pub(super) fn check(folder: &Path) -> Result<bool, StoreError> {
    private(folder, "folder", 0o700)
}

/// Whether the file is there, and only its owner can use it.
pub(super) fn check_file(file: &Path) -> Result<bool, StoreError> {
    private(file, "file", 0o600)
}

fn private(path: &Path, wanted: &'static str, mode: u32) -> Result<bool, StoreError> {
    let metadata = match std::fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(at(path)(error)),
    };
    if metadata.is_dir() != (wanted == "folder") {
        return Err(StoreError::Kind {
            path: path.to_owned(),
            wanted,
        });
    }
    let found = metadata.permissions().mode() & 0o777;
    if found & 0o077 != 0 {
        return Err(StoreError::Open {
            path: path.to_owned(),
            found,
            wanted: mode,
        });
    }
    Ok(true)
}

/// Makes the folder for its owner only, or checks the one that is there.
pub(super) fn make(folder: &Path) -> Result<(), StoreError> {
    if check(folder)? {
        return Ok(());
    }
    if let Some(parent) = folder.parent() {
        std::fs::create_dir_all(parent).map_err(at(parent))?;
    }
    match DirBuilder::new().mode(0o700).create(folder) {
        // The rights asked for at the start can be narrowed by the system; these are exact.
        Ok(()) => {
            std::fs::set_permissions(folder, Permissions::from_mode(0o700)).map_err(at(folder))
        }
        // Another program made it just now.
        Err(error) if error.kind() == ErrorKind::AlreadyExists => check(folder).map(drop),
        Err(error) => Err(at(folder)(error)),
    }
}

/// Makes an empty file for its owner only, or checks the one that is there.
pub(super) fn make_private_file(file: &Path) -> Result<(), StoreError> {
    match OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(file)
    {
        Ok(made) => made
            .set_permissions(Permissions::from_mode(0o600))
            .map_err(at(file)),
        Err(error) if error.kind() == ErrorKind::AlreadyExists => check_file(file).map(drop),
        Err(error) => Err(at(file)(error)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_folder_is_the_asked_one_or_the_one_of_this_user() {
        let home = || Some(PathBuf::from("/home/ann"));
        let folder = |asked: &str, root| data_folder(Some(asked.into()), root, home()).unwrap();
        assert_eq!(folder("/srv/data", true), Path::new("/srv/data"));
        assert!(folder("data", false).is_absolute());
        assert_eq!(folder("", true), Path::new("/var/lib/orcargo"));
        assert_eq!(
            data_folder(None, false, home()).unwrap(),
            Path::new("/home/ann/.local/share/orcargo")
        );
        for home in [None, Some(PathBuf::new())] {
            assert!(matches!(
                data_folder(None, false, home),
                Err(StoreError::NoHome)
            ));
        }
    }
}
