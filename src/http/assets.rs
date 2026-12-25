//! The files of the page. They are part of this program, hold nothing about a stack, and need no key.

use axum::body::Body;
use axum::http::{Method, Response, StatusCode};

use super::entry::{refused, text, PLAIN};

const PAGE: &str = include_str!("../../webapp/page/index.html");
const SCRIPT: &str = include_str!("../../webapp/page/app.js");
const STYLE: &str = include_str!("../../webapp/page/app.css");
const LICENSES: &str = include_str!("../../webapp/page/licenses.md");

pub(crate) fn answer(method: &Method, path: &str) -> Response<Body> {
    if method != Method::GET {
        return refused(StatusCode::METHOD_NOT_ALLOWED);
    }
    let (kind, file) = match path {
        "/" => ("text/html; charset=utf-8", PAGE),
        "/app.js" => ("text/javascript; charset=utf-8", SCRIPT),
        "/app.css" => ("text/css; charset=utf-8", STYLE),
        "/licenses.md" => (PLAIN, LICENSES),
        _ => return refused(StatusCode::NOT_FOUND),
    };
    text(StatusCode::OK, kind, file)
}
