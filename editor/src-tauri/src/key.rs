//! The GitHub key lives in Windows Credential Manager, locked to this Windows user.
use windows::core::{w, PCWSTR, PWSTR};
use windows::Win32::Security::Credentials::*;
#[cfg(not(test))]
const NAME: PCWSTR = w!("Nafisa: horia website");
#[cfg(not(test))]
const KEEP: CRED_PERSIST = CRED_PERSIST_LOCAL_MACHINE;
// The test entry has its own name and disappears when Windows signs out.
#[cfg(test)]
const NAME: PCWSTR = w!("Nafisa: unit test");
#[cfg(test)]
const KEEP: CRED_PERSIST = CRED_PERSIST_SESSION;

pub fn read() -> Option<String> {
    unsafe {
        let mut c: *mut CREDENTIALW = std::ptr::null_mut();
        CredReadW(NAME, CRED_TYPE_GENERIC, None, &mut c).ok()?;
        let b = std::slice::from_raw_parts((*c).CredentialBlob, (*c).CredentialBlobSize as usize).to_vec();
        CredFree(c as _);
        String::from_utf8(b).ok()
    }
}
pub fn write(t: &str) -> Result<(), String> {
    let mut b = t.as_bytes().to_vec();
    let c = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: PWSTR(NAME.0 as *mut u16),
        CredentialBlobSize: b.len() as u32,
        CredentialBlob: b.as_mut_ptr(),
        Persist: KEEP,
        ..Default::default()
    };
    unsafe { CredWriteW(&c, 0) }.map_err(|x| format!("file: {x}"))
}
pub fn delete() -> Result<(), String> {
    unsafe { CredDeleteW(NAME, CRED_TYPE_GENERIC, None) }.map_err(|x| format!("file: {x}"))
}

#[cfg(test)]
#[test]
fn windows_keeps_the_key() {
    write("example-not-a-key").unwrap();
    assert_eq!(read().as_deref(), Some("example-not-a-key"));
}
