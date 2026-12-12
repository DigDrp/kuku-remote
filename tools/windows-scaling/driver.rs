use std::{hint::black_box, time::Instant};
use windows::Win32::{
    Foundation::HMODULE,
    Graphics::{Direct3D::D3D_DRIVER_TYPE_HARDWARE, Direct3D11::*, Dxgi::Common::*},
};

fn main() -> windows::core::Result<()> {
    assert!(std::arch::is_x86_feature_detected!("sse4.1"));
    let (mut dev, mut ctx) = (None, None);
    unsafe {
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut dev),
            None,
            Some(&mut ctx),
        )?;
    }
    let (dev, ctx) = (dev.unwrap(), ctx.unwrap());
    for (w, h, cap) in [
        (3840, 2160, 1080),
        (2560, 1440, 720),
        (3840, 2160, 1440),
        (2560, 1440, 1080),
        (1920, 1080, 900),
    ] {
        for format in [DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_FORMAT_R8G8B8A8_UNORM] {
            let desc = D3D11_TEXTURE2D_DESC {
                Width: w,
                Height: h,
                MipLevels: 1,
                ArraySize: 1,
                Format: format,
                SampleDesc: DXGI_SAMPLE_DESC {
                    Count: 1,
                    Quality: 0,
                },
                Usage: D3D11_USAGE_DEFAULT,
                ..Default::default()
            };
            let mut seed = 17u32;
            let data: Vec<u32> = (0..w * h)
                .map(|_| {
                    seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                    seed
                })
                .collect();
            let init = D3D11_SUBRESOURCE_DATA {
                pSysMem: data.as_ptr().cast(),
                SysMemPitch: w * 4,
                SysMemSlicePitch: 0,
            };
            let staging = D3D11_TEXTURE2D_DESC {
                Usage: D3D11_USAGE_STAGING,
                CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                ..desc
            };
            let (mut image, mut read) = (None, None);
            let (image, read) = unsafe {
                dev.CreateTexture2D(&desc, Some(&init), Some(&mut image))?;
                dev.CreateTexture2D(&staging, None, Some(&mut read))?;
                (image.unwrap(), read.unwrap())
            };
            let mut samples = [Vec::new(), Vec::new()];
            for n in 0..55 {
                for which in [n % 2, 1 - n % 2] {
                    let mut map = D3D11_MAPPED_SUBRESOURCE::default();
                    unsafe {
                        ctx.CopyResource(&read, &image);
                        ctx.Map(&read, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
                    }
                    let base = map.pData.cast::<u8>().cast_const();
                    let pitch = map.RowPitch as usize;
                    assert_eq!((base as usize | pitch) & 15, 0);
                    let func = [
                        old::read_d3d11_mapped_to_rgba,
                        new::read_d3d11_mapped_to_rgba,
                    ][which];
                    let t = Instant::now();
                    let result = unsafe { func(base, pitch, w, h, format, cap) }.unwrap();
                    let elapsed = t.elapsed().as_secs_f64() * 1000.0;
                    if n == 0 && which == 1 {
                        let expected = unsafe {
                            old::read_d3d11_mapped_to_rgba(base, pitch, w, h, format, cap)
                        }
                        .unwrap();
                        assert!(result == expected);
                        old::return_pooled_rgba_vec(expected.2);
                    }
                    unsafe { ctx.Unmap(&read, 0) };
                    if n >= 5 {
                        samples[which].push(elapsed);
                    }
                    let recycle = [old::return_pooled_rgba_vec, new::return_pooled_rgba_vec][which];
                    recycle(black_box(result.2));
                }
            }
            for times in &mut samples {
                times.sort_by(f64::total_cmp);
            }
            let median = |v: &[f64]| (v[24] + v[25]) / 2.0;
            let (a, b) = (median(&samples[0]), median(&samples[1]));
            let fmt = if format == DXGI_FORMAT_B8G8R8A8_UNORM {
                "BGRA"
            } else {
                "RGBA"
            };
            println!(
                "{fmt} {w}x{h} -> {cap}p, identical, n=50, median {a:.3} -> {b:.3} ms ({:+.1}%), p95 {:.3} -> {:.3} ms",
                (b / a - 1.) * 100.,
                samples[0][47],
                samples[1][47]
            );
        }
    }
    Ok(())
}
