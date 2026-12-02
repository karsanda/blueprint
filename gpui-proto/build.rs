// PROTOTYPE — throwaway. libxkbcommon-x11-dev isn't installed here, only the runtime .so.0, so
// syslib/ holds the unversioned link the linker needs. Unnecessary once the -dev package is installed.
fn main() {
    let dir = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    println!("cargo:rustc-link-search=native={dir}/syslib");
}
