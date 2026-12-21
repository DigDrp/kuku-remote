# KuKu Remote Private Edition（私有版）

本目录记录 `DigDrp/kuku-remote` 仓库 `private-edition` 分支的私有化构建约束。此分支不应调用 KuKu 官方账号、OAuth、云端设备网格、官方中继或官方更新服务。

## 一、构建约束

本分支中核心 crate、Backend、Tauri App 和 Lite 均默认启用 `private-edition`，Vite 也固定关闭 Cloud。启用 `cloud` Feature 会在 Rust 编译阶段失败。

为保证发布构建可复现，仍建议显式使用 `--no-default-features`，选择目标角色并附加 `private-edition`。不要使用上游官方安装包，也不要使用旧版默认开启 Cloud 的构建命令。

桌面完整版：

```bash
pnpm install --frozen-lockfile
pnpm run build:private-ui
pnpm run tauri:build:private
```

也可以直接调用 Tauri CLI：

```bash
KUKU_PRIVATE_EDITION=1 KUKU_ENABLE_CLOUD=0 \
pnpm exec tauri build --no-default-features --features flavor-full,private-edition
```

Linux / Windows / macOS 桌面版使用相同的角色 Feature，需在对应平台安装 Tauri/Rust 系统依赖后构建。

Android（arm64）角色构建：

```bash
cargo build -p kuku-remote-app --target aarch64-linux-android --no-default-features --features flavor-full,private-edition --locked
cargo build -p kuku-remote-app --target aarch64-linux-android --no-default-features --features flavor-controller,private-edition --locked
cargo build -p kuku-remote-app --target aarch64-linux-android --no-default-features --features flavor-agent,private-edition --locked
```

iOS / iPadOS 使用 `flavor-controller,private-edition` 并在 macOS/Xcode 环境构建。上游 iOS 能力是控制端和屏幕共享，不应宣称可作为完整远程主机提供桌面被控、终端和文件服务。

### Android 私有被控端（可选）

本分支应用标识为 `com.digdrp.kukuremote`，与上游官方包名隔离。Android 被控端是**显式启用**的独立 Feature，普通桌面构建不会启用：

```bash
KUKU_ANDROID_TARGET=aarch64-linux-android \
KUKU_ANDROID_FLAVOR=flavor-agent \
KUKU_CUSTOM_MOBILE_APP_ID=com.digdrp.kukuremote \
pnpm run check:private-android-host
```

该命令只做 Android Rust Feature 编译检查，**目前不会生成或签名 APK**。该 Feature 仅适用于 Android，构建时要求自定义包名与 `src-tauri/tauri.conf.json` 的 identifier 一致，并拒绝官方包名。它不会启用上游“免认证/不受限制”的移动端被控模式。

启用 Android 被控前，至少必须配置一种本地认证因子（强静态 PIN、动态安全码或主机 TOTP），并保持手动审批开启。仅配置 Relay 不能绕过这两项要求。上游移动端反诈确认流程仍然保留。iOS 不启用该被控 Feature，继续保持控制端/屏幕共享能力边界。

## 二、保留的连接与功能

保留远程桌面、文件传输、终端、剪贴板，以及上游支持的平台原生采集/输入能力。私有网络连接顺序：

1. LAN 发现与直连；
2. WAN P2P / NAT 穿透；
3. 管理员明确配置的自建 `kuku-relay`。

所有私有路径失败时，必须返回明确错误；不得显示或自动选择官方中继作为备选，也不得改走官方 Cloud。

## 三、安全要求

- 保留 X25519 + HKDF-SHA256 + ChaCha20-Poly1305 端到端加密。
- 保留 Ed25519 主机身份固定/验证、控制端身份密钥与可信控制端列表。
- 保留动态安全码、强凭据、主机审批、权限范围和安全审计。
- 设备 ID 只能作为设备定位符，不能单独授权连接。
- 不得通过关闭 `auth_required` 或跳过 E2EE 来实现免账号连接。

## 四、验收标准

发布前至少完成：

- Rust 私有 Feature 编译检查与单元测试；
- 前端 TypeScript/Vite 私有构建；
- Windows、Linux、macOS、Android 和 iOS 可用目标的 CI 构建；
- LAN、P2P、自建 Relay 正常连接及 Relay 不可达时的 fail-closed 测试；
- 阻断 `kukuvm.com` 官方控制/中继域名后的运行抓包，确认没有 OAuth、云心跳、遥测、自动更新和官方中继请求；
- 核验设备配对、身份变更、主机审批、文件、终端、剪贴板权限和 E2EE。

当前文档描述的是构建目标和验收约束；未经 CI 和真实网络抓包验证，不应把私有版标记为生产就绪。
