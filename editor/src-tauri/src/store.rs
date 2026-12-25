//! The copy of the site on this laptop, and everything that talks to GitHub.
//! work/   what she sees and edits (content/, site/, public/)
//! mine/   her private PDFs, never uploaded
//! base.json   which version of the repo `work` started from
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha1::{Digest, Sha1};
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard};
use std::path::{Path, PathBuf};
use std::{fs, io, thread, time::Duration};

pub const REPO: &str = "eng-asl/horia";
const HOME: &str = "https://eng-asl.github.io/horia";
const PARTS: [&str; 3] = ["content/", "site/", "public/"];
/// Uploads. They go online only while something published points at them.
const UPLOADS: [&str; 2] = ["public/files/", "public/up/"];

/// Errors are short codes the window turns into Arabic, or "github: details".
pub type Res<T> = Result<T, String>;
type Files = BTreeMap<String, String>;

#[derive(Serialize, Deserialize, Default, Clone)]
struct Base {
    head: String,
    files: Files,
    /// False while the source was saved to GitHub but the finished site was not.
    #[serde(default)]
    site_done: bool,
}

pub struct Store {
    pub dir: PathBuf,
    pub test: bool,
    api: String,
    raw: String,
    home: String,
    http: ureq::Agent,
    busy: Mutex<()>,
}

fn e<E: std::fmt::Display>(x: E) -> String {
    format!("file: {x}")
}

pub fn blob_sha(b: &[u8]) -> String {
    let mut h = Sha1::new();
    h.update(format!("blob {}\0", b.len()));
    h.update(b);
    h.finalize().iter().map(|x| format!("{x:02x}")).collect()
}

/// Only plain relative paths inside the folders the window may touch.
pub fn safe(p: &str, roots: &[&str]) -> Res<()> {
    let ok = roots.iter().any(|r| p.starts_with(r))
        && p.len() < 200
        && p.chars().all(|c| c.is_ascii_alphanumeric() || "/._- ".contains(c))
        && p.split('/').all(|s| !s.is_empty() && !s.starts_with('.') && !s.ends_with(['.', ' ']));
    if ok { Ok(()) } else { Err("path".into()) }
}

/// Three-way merge: `l` is hers, `r` is the repo's. When both changed the same thing hers stays, and `n` counts it.
pub fn merge(b: Option<&Value>, l: Option<&Value>, r: Option<&Value>, n: &mut u32) -> Option<Value> {
    if l == r || r == b {
        return l.cloned();
    }
    if l == b {
        return r.cloned();
    }
    match (b, l, r) {
        (Some(Value::Object(b)), Some(Value::Object(l)), Some(Value::Object(r))) => {
            let mut o = Map::new();
            for k in l.keys().chain(r.keys().filter(|k| !l.contains_key(*k))) {
                if let Some(v) = merge(b.get(k), l.get(k), r.get(k), n) {
                    o.insert(k.clone(), v);
                }
            }
            Some(Value::Object(o))
        }
        (Some(Value::Array(b)), Some(Value::Array(l)), Some(Value::Array(r))) if b.len() == l.len() && l.len() == r.len() => {
            Some(Value::Array((0..l.len()).filter_map(|i| merge(b.get(i), l.get(i), r.get(i), n)).collect()))
        }
        _ => {
            *n += 1;
            l.cloned()
        }
    }
}

fn walk(root: &Path, at: &Path, out: &mut Vec<String>) {
    for x in fs::read_dir(at).into_iter().flatten().flatten() {
        let p = x.path();
        if p.is_dir() {
            walk(root, &p, out);
        } else if let Ok(r) = p.strip_prefix(root) {
            let r = r.to_string_lossy().replace('\\', "/");
            if !r.ends_with(".tmp") {
                out.push(r);
            }
        }
    }
}

/// Write beside the file and swap, so a power cut never leaves half a file.
fn save(p: &Path, b: &[u8]) -> Res<()> {
    fs::create_dir_all(p.parent().unwrap()).map_err(e)?;
    let t = PathBuf::from(format!("{}.tmp", p.display()));
    fs::write(&t, b).map_err(e)?;
    fs::rename(&t, p).map_err(e)
}

fn draft(v: &Value) -> bool {
    v["draft"] == json!(true)
}

impl Store {
    pub fn new() -> Self {
        let env = |k: &str| std::env::var(k).ok().filter(|s| !s.is_empty());
        let t = env("HORIA_TEST_DIR");
        let test = t.is_some();
        // Another address is accepted only together with a test folder, which never sees the real key.
        let host = env("HORIA_TEST_API").filter(|_| test);
        let at = |real: &str, sub: &str| host.as_ref().map_or(real.to_string(), |h| format!("{h}{sub}"));
        let dir = t.map(PathBuf::from).unwrap_or_else(|| PathBuf::from(env("APPDATA").unwrap_or_else(|| ".".into())).join("Nafisa"));
        let _ = fs::create_dir_all(&dir);
        let http = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(120)))
            .timeout_connect(Some(Duration::from_secs(12)))
            .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
            .user_agent("Nafisa-editor")
            .build()
            .into();
        Store { dir, test, api: at("https://api.github.com", "/api"), raw: at("https://raw.githubusercontent.com", "/raw"), home: at(HOME, "/home"), http, busy: Mutex::new(()) }
    }
    pub fn work(&self) -> PathBuf {
        self.dir.join("work")
    }
    pub fn root(&self, p: &str) -> PathBuf {
        if p.starts_with("mine/") { self.dir.join(p) } else { self.work().join(p) }
    }
    fn lock(&self) -> MutexGuard<'_, ()> {
        self.busy.lock().unwrap_or_else(|x| x.into_inner())
    }
    fn base(&self) -> Base {
        fs::read(self.dir.join("base.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }
    fn keep(&self, b: &Base) -> Res<()> {
        save(&self.dir.join("base.json"), &serde_json::to_vec(b).map_err(e)?)
    }
    fn token(&self) -> Option<String> {
        if self.test { fs::read_to_string(self.dir.join("test-key")).ok() } else { crate::key::read() }
    }

    // ---- GitHub
    fn call(&self, method: &str, path: &str, body: Option<Value>, key: Option<&str>) -> Res<Value> {
        let url = format!("{}/repos/{REPO}{path}", self.api);
        let mut q = ureq::http::Request::builder().method(method).uri(url).header("Accept", "application/vnd.github+json").header("X-GitHub-Api-Version", "2022-11-28");
        if let Some(t) = key {
            q = q.header("Authorization", format!("Bearer {t}"));
        }
        let data = body.map(|b| b.to_string()).unwrap_or_default();
        let q = q.header("Content-Type", "application/json").body(data).map_err(|_| "token".to_string())?;
        let mut r = self.http.run(q).map_err(|_| "offline".to_string())?;
        let code = r.status().as_u16();
        let out_of = r.headers().get("x-ratelimit-remaining").is_some_and(|v| v == "0");
        let b = r.body_mut().with_config().limit(80_000_000).read_to_vec().map_err(|_| "offline".to_string())?;
        let v: Value = serde_json::from_slice(&b).unwrap_or(Value::Null);
        match code {
            200..=299 => Ok(v),
            401 => Err("token".into()),
            403 | 429 if out_of || code == 429 => Err("limit".into()),
            403 | 404 if method != "GET" => Err("scope".into()),
            409 | 422 if method == "PATCH" => Err("moved".into()),
            500.. => Err("offline".into()),
            _ => Err(format!("github: {code} {}", v["message"].as_str().unwrap_or(""))),
        }
    }
    fn get(&self, path: &str) -> Res<Value> {
        let t = self.token();
        match self.call("GET", path, None, t.as_deref()) {
            // An expired key must not stop her from reading a public repo.
            Err(x) if x == "token" && t.is_some() => self.call("GET", path, None, None),
            x => x,
        }
    }
    fn send(&self, method: &str, path: &str, body: Value) -> Res<Value> {
        self.call(method, path, Some(body), Some(&self.token().ok_or("no-token")?))
    }
    fn sha(v: &Value) -> Res<String> {
        v.as_str().map(String::from).ok_or_else(|| "github: unexpected answer".into())
    }
    fn tip(&self, branch: &str) -> Res<String> {
        Self::sha(&self.get(&format!("/git/ref/heads/{branch}"))?["object"]["sha"])
    }
    fn tree(&self, at: &str) -> Res<Files> {
        let v = self.get(&format!("/git/trees/{at}?recursive=1"))?;
        if v["truncated"] == json!(true) {
            return Err("github: tree too large".into());
        }
        let a = v["tree"].as_array().ok_or("github: unexpected answer")?;
        Ok(a.iter().filter(|x| x["type"] == "blob").filter_map(|x| Some((x["path"].as_str()?.to_string(), x["sha"].as_str()?.to_string()))).collect())
    }
    fn raw(&self, at: &str, path: &str) -> Res<Vec<u8>> {
        let url = format!("{}/{REPO}/{at}/{}", self.raw, path.replace(' ', "%20"));
        let mut last = "offline".to_string();
        for i in 0..3 {
            thread::sleep(Duration::from_millis(400 * i));
            match self.http.get(&url).call() {
                Ok(mut r) if r.status().as_u16() == 200 => match r.body_mut().with_config().limit(110_000_000).read_to_vec() {
                    Ok(b) => return Ok(b),
                    Err(_) => last = "offline".into(),
                },
                Ok(r) => last = format!("github: {} {path}", r.status().as_u16()),
                Err(_) => last = "offline".into(),
            }
        }
        Err(last)
    }
    /// Download several files at once and check each against its fingerprint.
    fn fetch(&self, at: &str, want: &[(String, String)], tell: &(dyn Fn(usize, usize) + Sync)) -> Res<BTreeMap<String, Vec<u8>>> {
        let (next, out, bad) = (Mutex::new(0usize), Mutex::new(BTreeMap::new()), Mutex::new(None::<String>));
        thread::scope(|s| {
            for _ in 0..6.min(want.len()) {
                s.spawn(|| loop {
                    let i = { let mut n = next.lock().unwrap(); *n += 1; *n - 1 };
                    if i >= want.len() || bad.lock().unwrap().is_some() {
                        break;
                    }
                    let (p, sha) = &want[i];
                    match self.raw(at, p) {
                        Ok(b) if &blob_sha(&b) == sha => {
                            let mut o = out.lock().unwrap();
                            o.insert(p.clone(), b);
                            tell(o.len(), want.len());
                        }
                        Ok(_) => *bad.lock().unwrap() = Some(format!("github: {p} arrived damaged")),
                        Err(x) => *bad.lock().unwrap() = Some(x),
                    }
                });
            }
        });
        match bad.into_inner().unwrap() {
            Some(x) => Err(x),
            None => Ok(out.into_inner().unwrap()),
        }
    }

    // ---- the laptop copy
    fn local(&self, p: &str) -> Option<String> {
        fs::read(self.work().join(p)).ok().map(|b| blob_sha(&b))
    }
    pub fn state(&self) -> Value {
        let b = self.base();
        json!({"ready": !b.head.is_empty(), "key": self.token().is_some(), "head": b.head, "siteDone": b.site_done, "test": self.test})
    }
    /// Bring in what changed in the repo without losing her unpublished work.
    pub fn pull(&self, tell: &(dyn Fn(usize, usize) + Sync)) -> Res<Value> {
        let _g = self.lock();
        let base = self.base();
        let head = self.tip("main")?;
        if head == base.head {
            return Ok(json!({"changed": 0, "kept": []}));
        }
        let mut remote = self.tree(&head)?;
        remote.retain(|p, _| PARTS.iter().any(|x| p.starts_with(x)) && safe(p, &PARTS).is_ok());
        let mut paths: Vec<&String> = base.files.keys().chain(remote.keys()).collect();
        paths.sort();
        paths.dedup();
        let (mut take, mut join, mut drop, mut kept) = (vec![], vec![], vec![], vec![]);
        for p in paths {
            let (b, r, l) = (base.files.get(p), remote.get(p), self.local(p));
            if (r == b && !(p.starts_with("site/") && l.as_ref() != r)) || l.as_ref() == r {
                continue;
            }
            if l.as_ref() == b || p.starts_with("site/") {
                match r {
                    Some(s) => take.push((p.clone(), s.clone())),
                    None => drop.push(p.clone()),
                }
            } else if let (Some(_), Some(s), Some(_), true) = (b, r, &l, p.ends_with(".json")) {
                join.push((p.clone(), s.clone()));
            } else {
                kept.push(p.clone());
            }
        }
        let new = self.fetch(&head, &[take.clone(), join.clone()].concat(), tell)?;
        let old = self.fetch(&base.head, &join.iter().map(|(p, _)| (p.clone(), base.files[p].clone())).collect::<Vec<_>>(), &|_, _| {})?;
        for (p, _) in &take {
            save(&self.work().join(p), &new[p])?;
        }
        for (p, _) in &join {
            let mine = fs::read(self.work().join(p)).map_err(e)?;
            let j = |b: &[u8]| serde_json::from_slice::<Value>(b).ok();
            let mut n = 0;
            if let Some(v) = merge(j(&old[p]).as_ref(), j(&mine).as_ref(), j(&new[p]).as_ref(), &mut n) {
                save(&self.work().join(p), &pretty(&v))?;
            }
            if n > 0 {
                kept.push(p.clone());
            }
        }
        for p in &drop {
            self.trash(p)?;
        }
        let first = base.head.is_empty();
        self.keep(&Base { head, files: remote, site_done: first || base.site_done })?;
        Ok(json!({"changed": take.len() + join.len() + drop.len(), "kept": kept}))
    }
    pub fn read(&self) -> Res<Files> {
        let (mut v, mut o) = (vec![], Files::new());
        walk(&self.work(), &self.work().join("content"), &mut v);
        for p in v.into_iter().filter(|p| p.ends_with(".json")) {
            let s = fs::read_to_string(self.work().join(&p)).map_err(e)?;
            o.insert(p, s);
        }
        if let Ok(s) = fs::read_to_string(self.dir.join("mine/library.json")) {
            o.insert("mine/library.json".into(), s);
        }
        Ok(o)
    }
    fn trash(&self, p: &str) -> Res<()> {
        let from = self.root(p);
        if !from.exists() {
            return Ok(());
        }
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let to = self.dir.join("trash").join(format!("{t}-{}", p.replace('/', "~")));
        fs::create_dir_all(to.parent().unwrap()).map_err(e)?;
        fs::rename(from, to).map_err(e)
    }
    /// None moves the file to the trash folder on this laptop.
    pub fn write(&self, p: &str, text: Option<&str>) -> Res<()> {
        safe(p, &["content/", "mine/"])?;
        match text {
            None => self.trash(p),
            Some(s) if p.ends_with(".json") && serde_json::from_str::<Value>(s).is_ok() => save(&self.root(p), s.as_bytes()),
            _ => Err("path".into()),
        }
    }
    pub fn put(&self, p: &str, b: &[u8]) -> Res<()> {
        safe(p, &[UPLOADS[0], UPLOADS[1], "mine/files/"])?;
        let ok = if p.ends_with(".pdf") { b.starts_with(b"%PDF-") } else { p.ends_with(".webp") && b.len() > 12 && &b[8..12] == b"WEBP" };
        if !ok {
            return Err("kind".into());
        }
        if b.len() > 95_000_000 {
            return Err("big".into());
        }
        save(&self.root(p), b)
    }
    pub fn copy(&self, from: &str, to: &str) -> Res<()> {
        safe(from, &["mine/files/", UPLOADS[0]])?;
        safe(to, &["mine/files/", UPLOADS[0]])?;
        let b = fs::read(self.root(from)).map_err(e)?;
        self.put(to, &b)
    }
    pub fn remove_mine(&self, p: &str) -> Res<()> {
        safe(p, &["mine/files/"])?;
        self.trash(p)
    }

    // ---- what goes online
    /// Every file that should be public. Drafts, and uploads nothing public points at, stay here.
    fn public(&self, base: &Base) -> Res<Files> {
        let (mut v, mut o, mut text) = (vec![], Files::new(), String::new());
        walk(&self.work(), &self.work().join("content"), &mut v);
        for p in v.drain(..) {
            let b = fs::read(self.work().join(&p)).map_err(e)?;
            let j: Value = serde_json::from_slice(&b).map_err(|_| format!("broken: {p}"))?;
            if p.starts_with("content/notes/") && draft(&j) {
                continue;
            }
            text += &j.to_string();
            o.insert(p, blob_sha(&b));
        }
        walk(&self.work(), &self.work().join("public"), &mut v);
        for p in v {
            let upload = UPLOADS.iter().any(|u| p.starts_with(u)) && !p.ends_with(".gitkeep");
            if (upload || !base.files.contains_key(&p)) && !text.contains(&p["public/".len()..]) {
                continue;
            }
            o.insert(p.clone(), self.local(&p).ok_or("file: unreadable")?);
        }
        Ok(o)
    }
    fn diff(base: &Base, now: &Files) -> Vec<(String, &'static str)> {
        let old = |p: &String| p.starts_with("content/") || p.starts_with("public/");
        let mut v: Vec<_> = now.iter().filter(|(p, s)| base.files.get(*p) != Some(*s)).map(|(p, _)| (p.clone(), if base.files.contains_key(p) { "edit" } else { "add" })).collect();
        v.extend(base.files.keys().filter(|p| old(p) && !now.contains_key(*p)).map(|p| (p.clone(), "delete")));
        v
    }
    pub fn changes(&self) -> Res<Value> {
        let b = self.base();
        Ok(json!(Self::diff(&b, &self.public(&b)?)))
    }
    fn commit(&self, branch: &str, tree: Value, parent: &str, msg: &str) -> Res<String> {
        let t = Self::sha(&self.send("POST", "/git/trees", tree)?["sha"])?;
        let c = Self::sha(&self.send("POST", "/git/commits", json!({"message": msg, "tree": t, "parents": [parent]}))?["sha"])?;
        self.send("PATCH", &format!("/git/refs/heads/{branch}"), json!({"sha": c, "force": false}))?;
        Ok(c)
    }
    /// 1. save the source to main. 2. save the finished pages to gh-pages, which GitHub serves.
    pub fn publish(&self, msg: &str, pages: &Files, copy: &[String]) -> Res<String> {
        let _g = self.lock();
        let mut base = self.base();
        self.token().ok_or("no-token")?;
        if self.tip("main")? != base.head {
            return Err("moved".into());
        }
        let now = self.public(&base)?;
        let ch = Self::diff(&base, &now);
        if !ch.is_empty() {
            let mut t = vec![];
            for (p, how) in &ch {
                let sha = if *how == "delete" {
                    Value::Null
                } else {
                    let b = fs::read(self.work().join(p)).map_err(e)?;
                    let s = self.send("POST", "/git/blobs", json!({"content": B64.encode(&b), "encoding": "base64"}))?["sha"].clone();
                    if s != json!(blob_sha(&b)) {
                        return Err(format!("github: {p} arrived damaged"));
                    }
                    s
                };
                t.push(json!({"path": p, "mode": "100644", "type": "blob", "sha": sha}));
            }
            let root = Self::sha(&self.get(&format!("/git/commits/{}", base.head))?["tree"]["sha"])?;
            base.head = self.commit("main", json!({"base_tree": root, "tree": t}), &base.head, msg)?;
            base.files.retain(|p, _| p.starts_with("site/"));
            for (p, _) in &ch {
                base.files.remove(p);
            }
            base.files.extend(now);
            base.site_done = false;
            self.keep(&base)?;
        }
        let old_tip = self.tip("gh-pages")?;
        let old = self.tree(&old_tip)?;
        let known: std::collections::HashSet<&String> = old.values().collect();
        let mut new: BTreeMap<String, (String, Option<&str>)> = BTreeMap::new();
        for (p, s) in &base.files {
            if let Some(q) = p.strip_prefix("public/") {
                new.insert(q.into(), (s.clone(), None));
            }
        }
        for f in copy {
            let s = base.files.get(&format!("site/{f}")).ok_or(format!("github: site/{f} missing"))?;
            new.insert(format!("site/{f}"), (s.clone(), None));
        }
        let version = json!({"commit": base.head}).to_string();
        for (p, s) in pages.iter().map(|(p, s)| (p.as_str(), s.as_str())).filter(|(p, _)| *p != "version.json").chain([("version.json", version.as_str())]) {
            let sha = blob_sha(s.as_bytes());
            let send = !known.contains(&sha);
            new.insert(p.into(), (sha, send.then_some(s)));
        }
        if new.len() != old.len() || new.iter().any(|(p, (s, _))| old.get(p) != Some(s)) {
            let t: Vec<Value> = new
                .iter()
                .map(|(p, (s, c))| match c {
                    Some(c) => json!({"path": p, "mode": "100644", "type": "blob", "content": c}),
                    None => json!({"path": p, "mode": "100644", "type": "blob", "sha": s}),
                })
                .collect();
            self.commit("gh-pages", json!({ "tree": t }), &old_tip, &format!("Site from {}", base.head)).map_err(|x| if x == "moved" { "again".into() } else { x })?;
        }
        base.site_done = true;
        self.keep(&base)?;
        Ok(base.head)
    }
    /// The version visitors get right now.
    pub fn live(&self) -> Res<String> {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let mut r = self.http.get(format!("{}/version.json?t={t}", self.home)).call().map_err(|_| "offline".to_string())?;
        let v: Value = r.body_mut().read_json().map_err(|_| "offline".to_string())?;
        Self::sha(&v["commit"])
    }
    pub fn history(&self) -> Res<Value> {
        let v = self.get("/commits?sha=main&path=content&per_page=40")?;
        Ok(v.as_array().into_iter().flatten().map(|c| json!({"sha": c["sha"], "text": c["commit"]["message"], "date": c["commit"]["committer"]["date"]})).collect())
    }
    /// The words of an older version. Its pictures and PDFs are put back on the laptop if missing.
    pub fn version(&self, at: &str) -> Res<Files> {
        let _g = self.lock();
        if at.len() != 40 || !at.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("path".into());
        }
        let want: Vec<_> = self.tree(at)?.into_iter().filter(|(p, _)| safe(p, &["content/", "public/"]).is_ok() && (p.ends_with(".json") || !self.work().join(p).exists())).collect();
        let mut o = Files::new();
        for (p, b) in self.fetch(at, &want, &|_, _| {})? {
            if p.starts_with("content/") {
                o.insert(p, String::from_utf8(b).map_err(e)?);
            } else {
                save(&self.work().join(&p), &b)?;
            }
        }
        Ok(o)
    }
    /// Accept only a key made for selected repos, and prove it can write here before keeping it.
    pub fn set_key(&self, t: &str) -> Res<()> {
        let t = t.trim();
        if !t.starts_with("github_pat_") || !t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return Err("token-kind".into());
        }
        self.call("POST", "/git/blobs", Some(json!({"content": "Nafisa", "encoding": "utf-8"})), Some(t))?;
        if self.test { fs::write(self.dir.join("test-key"), t).map_err(e) } else { crate::key::write(t) }
    }
    pub fn drop_key(&self) -> Res<()> {
        if self.test { fs::remove_file(self.dir.join("test-key")).map_err(e) } else { crate::key::delete() }
    }
    /// Files for the preview: /mine/, /site/, and everything else from public/.
    pub fn serve(&self, path: &str) -> io::Result<Vec<u8>> {
        let p = path.trim_start_matches('/');
        let q = if p.starts_with("mine/") || p.starts_with("site/") { p.to_string() } else { format!("public/{p}") };
        safe(&q, &["mine/files/", "site/", "public/"]).map_err(|_| io::Error::from(io::ErrorKind::NotFound))?;
        fs::read(self.root(&q))
    }
}

/// The same layout the window writes: one space of indent and a final new line.
fn pretty(v: &Value) -> Vec<u8> {
    let mut b = vec![];
    let f = serde_json::ser::PrettyFormatter::with_indent(b" ");
    let _ = v.serialize(&mut serde_json::Serializer::with_formatter(&mut b, f));
    b.push(b'\n');
    b
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fingerprint_matches_git() {
        assert_eq!(blob_sha(b"hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
    }
    #[test]
    fn paths_stay_inside() {
        for p in ["../x", "content/../../x", "content/a\\b", "C:/x", "content//x", "content/.git/x", "site/app.js", "content/x:y", "content/", "content/a./b"] {
            assert!(safe(p, &["content/"]).is_err(), "{p}");
        }
        assert!(safe("content/notes/a-1.json", &["content/"]).is_ok());
    }
    #[test]
    fn merge_keeps_both_sides() {
        let (b, l, r) = (json!({"a":1,"b":{"x":1,"y":1},"c":[1,2]}), json!({"a":2,"b":{"x":1,"y":5},"c":[1,3]}), json!({"a":1,"b":{"x":9,"y":1},"c":[7,2],"d":4}));
        let mut n = 0;
        assert_eq!(merge(Some(&b), Some(&l), Some(&r), &mut n), Some(json!({"a":2,"b":{"x":9,"y":5},"c":[7,3],"d":4})));
        assert_eq!(n, 0);
        assert_eq!(merge(Some(&json!(1)), Some(&json!(2)), Some(&json!(3)), &mut n), Some(json!(2)));
        assert_eq!(n, 1);
    }
}
