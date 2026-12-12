# Windows 被控端缩放实测

本分支基于 [KuKu Remote 0.1.8.0081](https://github.com/kukuvm/kuku-remote/tree/9cabd7eddfcab4b1016a274dffadfd16fc374078)。优化范围是 Windows 被控端从已映射的 D3D11 纹理读取像素、转换颜色通道和缩放画面。连接方式、码率和视频编码配置保持不变。

## 测试结果

下表为 Windows 11 x64、Core i5-13400F、Rust 1.100.1 Release 构建下，单帧 BGRA 处理耗时的中位数。

| 源画面 → 输出 | 原版 | 此分支 | 耗时下降 |
| --- | ---: | ---: | ---: |
| 3840×2160 → 1920×1080 | 18.704 ms | 3.802 ms | 79.7% |
| 2560×1440 → 1280×720 | 8.256 ms | 1.685 ms | 79.6% |
| 3840×2160 → 2560×1440 | 29.457 ms | 16.990 ms | 42.3% |
| 2560×1440 → 1920×1080 | 16.267 ms | 9.642 ms | 40.7% |

测试使用 D3D11 硬件设备和固定种子生成的合成纹理，无需读取桌面或建立远控连接。每组先逐字节比较输出，再统计每版 5 次预热后交替执行的 50 次测量，每轮交换先后顺序。5 种分辨率组合分别测试 BGRA 和 RGBA，10 组输出均一致。[完整结果](./results.txt) 包含 P95 和 1080p → 900p 通用路径对照。

计时只包含 `read_d3d11_mapped_to_rgba`，包括获取输出缓冲区、像素转换和缩放。纹理复制、Map 等待、编码、网络传输和显示都在计时范围外。数值随硬件和系统负载变化，无法直接推算双机远控延迟或帧率。

## 代码改动

- [Windows 像素读取](../../src-tauri/src/desktop_host_windows.rs) 在宽高都减半时合并通道重排和 2×2 取平均。仅在 x86-64、SSE4.1、8 位 BGRA/RGBA 且行首和行跨度均满足 16 字节对齐时启用。四个像素相加后只舍入一次。
- [双线性缩放](../../crate/src/h264_vt.rs) 对水平 3→2 和 4→3 缩放使用固定采样权重，纵向仍按实际尺寸插值。复用行缓存时按当前有效宽度选择算法，避免分辨率变化后误用旧宽度。

## 在 Windows 上复测

请使用包含上游基线提交 `9cabd7e` 的 Git 克隆。下载源码 ZIP 或只克隆最新提交会缺少对照代码。需要 Git、Python 3、Rust MSVC 工具链、Visual Studio C++ Build Tools、Windows SDK、支持 SSE4.1 的 x64 CPU 和 D3D11 硬件设备。

在仓库根目录运行以下 PowerShell 命令。生成脚本从 Git 基线和当前工作区提取相关函数。每次修改缩放代码后，请重新生成再测试。

```powershell
python .\tools\windows-scaling\generate.py .
cargo run --release --locked --manifest-path .\tools\windows-scaling\Cargo.toml
```

以下命令运行 9 项核心视频测试、4 项 Windows 图像测试，并检查两个相关的 Rust 包。

```powershell
.\tools\windows-scaling\test-windows.ps1 -Repo .
cargo clippy --locked -p kuku-remote -p kuku-remote-app --all-targets -- -D warnings
```

应用库的测试程序在本机直接启动时会报 `0xc0000139`。上游的应用清单只链接到应用程序。复测脚本为测试程序单独嵌入 [Common Controls v6 声明](./tests.manifest)，无需提权，也不修改发布配置。
