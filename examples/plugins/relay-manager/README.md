# Orca 第三方中转管理插件（Relay Manager）

一个为 **Orca（`stablyai/orca`）** 开发的原生 v2 插件，用于在图形化侧边栏中集中管理多个第三方 API 中转站，并按 **AI 代理**、**项目**、**工作区** 独立绑定与切换中转配置。

## 核心特性

- **按代理独立配置**：内置 `claude`、`codex`、`gemini`、`deepseek`、`opencode`、`qwen-code`、`kimi`、`droid`、`grok` 预设，支持手动添加自定义代理 ID，并在启动未知新代理时自动发现。
- **三层作用域覆盖**：按 **工作区覆盖 > 项目覆盖 > 全局代理配置** 解析。选择“沿用代理原配置”后，插件保留原命令和环境。代理自身、系统代理和内置中转仍可能影响请求去向。
- **测试连接与模型获取**：在中转站管理页一键测试连通性与延迟，并拉取 `/v1/models`（或 Gemini `/v1beta/models`）缓存模型列表供快速选择。
- **配置迁移**：请用专用 API Key 字段保存密钥。额外环境变量和参数会写入普通配置。导出会省略专用密钥、额外变量、参数、探测结果及日志。分享前仍需检查站点地址、模型和名称。导入会替换配置，先核对预览再确认。
- **跟随 Orca 更新兼容**：内置 `orca.host.has()` 运行时特性检测、Hook 异常兜底（`onError: "pass"`）、Schema 版本迁移与 `npm run sync:orca` 一键兼容体检脚本。

## 本地开发与安装

```powershell
# 校验清单与渲染检查
orca plugin validate .
orca plugin check .

# 运行单元测试
orca plugin test .

# 加载到本机 Orca（首次需按提示传入 --approve 指纹）
orca plugin dev load .

# 打开右侧面板
orca plugin open local.orca-relay-manager
```

## Orca 升级后同步类型与校验

```powershell
npm run sync:orca
```
