# 配置与诊断

这是共享技能版。首次使用无需写入配置。仅要求检查时保持只读。

1. 检查 ~/.local/share/pstack-zh/current/release.json 与 ~/.agents/skills/poteto-mode/SKILL.md。按当前平台检查 ~/.codex/agents/ 下的 TOML 或 ~/.gemini/config/agents/ 下的 Markdown。角色为 poteto-agent 与 comment-sicko。分别报告文件是否存在和宿主是否确认加载。
2. 默认继承父会话。当前模型及可选项只以平台提供的信息为准。若无法枚举，说明未知。临时选择优先使用会话的模型选择器。不要修改平台全局默认模型、Cursor 规则或凭据。
3. 如用户明确要求持久调整角色模型，在本安装包目录运行 python3 pstack.py install，附加所需选项。Codex 使用 --codex-model 已确认的模型标识，Antigravity 使用 --agy-model inherit、flash 或 pro。两者均可指定 inherit 恢复继承。先核对本地上游版本与当前安装一致，避免意外切换版本。使用 status 复查，提示新会话生效。不要直接编辑版本目录。
