use std::cell::RefCell;
const MAX: usize = 4 * 1024 * 1024;
thread_local! {
    static BUFFERS: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}
#[no_mangle]
pub extern "C" fn abi_version() -> u32 { 1 }
#[no_mangle]
pub extern "C" fn setup(capacity: usize) -> usize {
    if capacity == 0 || capacity > MAX { return 0; }
    BUFFERS.with(|cell| {
        let mut b = cell.borrow_mut();
        if !b.is_empty() { return 0; }
        b.resize(3 * capacity, 0);
        b.as_mut_ptr() as usize
    })
}
fn scalar(op: u32, mask: u8, a: &[u8], b: &[u8], out: &mut [u8]) {
    match op {
        0 => out.copy_from_slice(a),
        1 => for (x,y) in out.iter_mut().zip(a) { *x = !*y; },
        2 => for (x,y) in out.iter_mut().zip(a) { *x = *y ^ mask; },
        3 => for (x,y) in out.iter_mut().zip(a) { *x = *y & 1; },
        4 => for ((x,y),z) in out.iter_mut().zip(a).zip(b) { *x = y.wrapping_add(*z); },
        _ => unreachable!(),
    }
}
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
fn apply(op: u32, mask: u8, a: &[u8], b: &[u8], out: &mut [u8]) {
    use core::arch::wasm32::*;
    let end = out.len() / 16 * 16;
    for i in (0..end).step_by(16) {
        // Every 16-byte load/store is within the validated equally sized slices.
        // The three regions are disjoint by split_at_mut below.
        unsafe {
            let x = v128_load(a.as_ptr().add(i).cast());
            let y = match op {
                0 => x,
                1 => v128_not(x),
                2 => v128_xor(x, i8x16_splat(mask as i8)),
                3 => v128_and(x, i8x16_splat(1)),
                4 => i8x16_add(x, v128_load(b.as_ptr().add(i).cast())),
                _ => unreachable!(),
            };
            v128_store(out.as_mut_ptr().add(i).cast(), y);
        }
    }
    scalar(op,mask,&a[end..],&b[end..],&mut out[end..]);
}
#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
fn apply(op: u32, mask: u8, a: &[u8], b: &[u8], out: &mut [u8]) {
    scalar(op,mask,a,b,out);
}
#[no_mangle]
pub extern "C" fn execute(op: u32, n: usize, mask: u32) -> u32 {
    if op > 4 || mask > 255 || n == 0 { return 0; }
    BUFFERS.with(|cell| {
        let mut buf = cell.borrow_mut();
        let cap = buf.len()/3;
        if n > cap { return 0; }
        let (a, rest) = buf.split_at_mut(cap);
        let (b, out) = rest.split_at_mut(cap);
        apply(op, mask as u8, &a[..n], &b[..n], &mut out[..n]);
        1
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn all_ops_and_tails() {
        let a: Vec<u8> = (0..257).map(|i| i as u8).collect();
        let b: Vec<u8> = a.iter().map(|x| x.wrapping_mul(7)).collect();
        for op in 0..5 {
            let mut out = vec![0; a.len()];
            apply(op,165,&a,&b,&mut out);
            for i in 0..out.len() {
                assert_eq!(out[i],match op {0=>a[i],1=>!a[i],2=>a[i]^165,3=>a[i]&1,_=>a[i].wrapping_add(b[i])});
            }
        }
    }
    #[test]
    fn invalid_abi() {
        assert_eq!(setup(0),0);assert_ne!(setup(17),0);assert_eq!(setup(17),0);
        assert_eq!(execute(5,1,0),0);assert_eq!(execute(0,18,0),0);assert_eq!(execute(0,17,0),1);
    }
}
