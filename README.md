# skillX

使用 **[skillX Web](https://skillx-gilt.vercel.app/web)** 在线选取和下载技能，或在 Mac 上为 **Codex、Antigravity、Cursor 和 Claude Code** 安装和管理技能。你可以查看中文介绍、检测本机兼容性、修复缺失的安装入口，也可以导入 GitHub 仓库和管理 MCP 服务。

**[下载 skillX v0.10.1 · macOS 安装包（17.9 MiB）](https://github.com/free2way/skillx/releases/download/v0.10.1/skillX-0.10.1-macOS-arm64.dmg)**　·　[官网下载页](https://skillx-gilt.vercel.app/)　·　[版本说明](https://github.com/free2way/skillx/releases/tag/v0.10.1)　·　[源码包](https://github.com/free2way/skillx/releases/download/v0.10.1/skillX-0.10.1-source.zip)　·　[SHA-256 校验文件](https://github.com/free2way/skillx/releases/download/v0.10.1/skillX-0.10.1-SHA256.txt)

> 适用于 **Apple Silicon（M 系列）和 macOS 15 或更高版本**，已在 macOS 15.5 测试。桌面版自带 Python 和前端，无需安装开发环境。Intel Mac 暂无安装包，可参考[源码版启动](#源码版启动)。

> **从 v0.6.0 至 v0.10.0 升级**　打开「软件更新」，检查新版并选择「一键升级并重启」。

> **从 v0.5.1 或更早版本升级**　请先退出旧版，手动安装本次 DMG。安装 v0.10.1 后，后续正式版可使用[软件更新](#软件更新)。

## Web 版

在浏览器中直接打开 **[skillX Web](https://skillx-gilt.vercel.app/web)**，无需登录或启动本地服务。公开目录包含 9 个来源的 683 条技能和 580 个 MCP 端点，固定版本取自仓库内的目录快照。桌面版仍可通过 [Mac 下载页](https://skillx-gilt.vercel.app/) 获取。

![skillX Web 技能市场](preview-web.png)

1. 用中文关键词、厂商、类别和依赖要求筛选。点击技能查看上游文件、静态兼容性提示和同名来源。主页的 pstack 入口支持一次选择整套中文技能。
2. 加入下载清单，选择目标客户端。使用 **ZIP 文件** 可手动安装，解压后先查看安装说明和脚本。文件按来源分开存放，有同名技能时只安装其中一个。需要套件共享文件时推荐使用导入包。
3. 使用 **skillX 导入包** 可生成加密的 `.skillx` 文件。请设置独立密码，在桌面版 v0.8.0 及以上版本的「备份与迁移」中解锁，**取消勾选「合并收藏与来源」** 以保留本机更新偏好，核对安装位置后确认。Web 导入包中的两项自动检查默认开启。若需要跟进官方来源更新，请在桌面版启用对应来源。
4. 在「MCP 服务」中选择服务和目标客户端，复制生成的 TOML 或 JSON 片段，合并到现有文件中。请保留已有配置并单独处理认证。

访客收藏和清单默认保存在当前浏览器。Cursor 文件来自网站自带的中文快照，其他来源由浏览器在打包时向 `raw.githubusercontent.com` 请求固定提交的文件并核对 SHA-256。导入包密码只在浏览器本地用于加密。请使用支持 Web Crypto 的现代浏览器。Web 版不读取电脑上的客户端配置或钥匙串。安装管理、依赖检测、真实 MCP 连接测试和私有仓库导入请使用桌面版或本地服务。

## 账号与同步

1. 在 [Web 版](https://skillx-gilt.vercel.app/web) 或 Mac 版右上角点击「登录 → 没有账号？注册」。用户名为 3 到 32 位英文字母、数字、短横线或下划线，以字母或数字开头，不区分大小写。密码至少 10 位，最多 72 字节。**请保存好密码，并在「账号与安全」中提前设置找回方式。**
2. 在另一端登录相同账号。打开头像可查看收藏、待下载项和每个技能的最近下载时间。点击购物袋可重新加入下载清单，点击 × 可删除该条下载记录。Web 在生成文件并发起下载后记录时间，无法判断浏览器是否最终保存了文件。
3. 访客清单独立保留。想把原有公开收藏和清单加入账号，选择「合并本机公开条目」。退出登录后恢复本机视图。登录不会安装技能，也不会启用来源。若桌面版提示条目不可用，请在「官方来源」启用对应厂商。
4. 打开应用时会提交变更、回到前台时检查更新，并约每 30 秒刷新。也可点击「立即同步」。不同条目独立合并，同一条目以服务器最后收到的更改为准。遇到网络中断，请保持页面打开并等到显示「已同步」再离开。

账号由 Supabase Auth 管理。注册函数把用户名映射到不可投递的内部账号标识，无需提交真实邮箱。公开目录中技能的编号、收藏及清单状态和最近下载时间存储在新加坡项目中，按账号隔离。Web 会话保存在浏览器，Mac 应用会话保存在钥匙串。私有仓库、自定义技能、MCP 凭据和本机路径不参加同步。请在共用设备上退出账号。离线备份沿用本机收藏，不包含账号会话和云端历史。

### 个人中心与账号安全

点击右上角头像，个人中心会显示昵称、用户名、加入日期、收藏和下载记录。「账号与安全」提供以下操作。

- **编辑昵称**。昵称最长 24 个字符。修改后仍使用原用户名登录。
- **修改密码**。输入当前密码，两次填写新密码，确认后重新登录。改密或找回不会更换账号或删除收藏、下载记录。
- **绑定或更换邮箱**。输入当前密码和可收信的邮箱，在原窗口填写邮件中的 8 位验证码。验证码 10 分钟有效，最多尝试 5 次。更换时，新地址验证通过后再替代旧地址。邮箱只用于找回，不代替用户名。
- **一次性恢复码**。验证当前密码后生成，完整内容只显示一次，请存入密码管理器。重新生成会让旧码失效。使用任一方式找回密码后，请重新生成恢复码。

忘记密码时点「登录 → 忘记密码？」。输入已验证的邮箱，查收邮件并填写验证码和新密码。也可以选「使用恢复码找回」，填写用户名、已保存的恢复码和新密码。邮件服务未配置时请使用恢复码。若两种方式均未提前设置，无法自助重置。

绑定邮箱为可选项。Supabase 保存验证过的邮箱和恢复凭证的校验值，Resend 负责投递验证码。应用不会将登录密码或恢复码发送给邮件服务。

**免登录同步**　访客可点云朵图标，在 iCloud Drive 或 OneDrive 等本机同步盘中选择同一专用文件夹。应用为每台设备写入独立的明文 JSON 文件，保存公开技能编号和增删版本。请使用个人目录，访问者能查看和改动清单。云盘客户端负责传输，断开不会删除本机或目录中的数据。最多支持 32 份设备文件。浏览器不支持目录授权时，可以选择「导出清单」和「合并清单文件」手动转移。该方式只同步收藏和待下载项。

## 三步开始使用

1. 下载并打开 `skillX-0.10.1-macOS-arm64.dmg`，把 **skillX.app** 拖到 **Applications（应用程序）**。升级时先退出旧版并停止旧版服务，再替换应用。
2. 推出磁盘镜像，从「应用程序」打开 skillX。请先安装再配置带认证的 MCP 服务，客户端需要稳定的应用路径。
3. 打开「技能市场」，选择安装位置和技能，核对来源、依赖后点「确认安装」。重新打开目标客户端或新建对话。可从技能详情进入[兼容性检测与修复](#兼容性检测与修复)。

**首次打开遇到开发者验证提示？** 本版使用本地临时签名，未获 Apple Developer ID 签名及公证。只有在确认下载来源可信、文件校验一致后，才考虑按照 [Apple 官方说明](https://support.apple.com/zh-cn/102445) 在「系统设置 → 隐私与安全性」中选择「仍要打开」。如果提示文件已损坏、含有恶意软件或校验不符，请停止安装。

<details>
<summary>核对下载文件的 SHA-256</summary>

将上方校验文件和安装包保存在同一文件夹。在终端进入该文件夹，执行以下命令。若网页直接显示校验文件内容，请右键链接并选择保存链接文件。

```sh
cd ~/Downloads
grep 'macOS-arm64.dmg$' skillX-0.10.1-SHA256.txt | shasum -a 256 -c -
```

安装包应显示 `OK`。如果还下载了源码包，可执行 `shasum -a 256 -c skillX-0.10.1-SHA256.txt` 同时核对两个文件。请选择名为 `skillX-0.10.1-source.zip` 的附件，GitHub 自动生成的 Source code 文件有不同的校验值。

</details>

![skillX 技能市场](preview.png)

内置目录涵盖 9 个厂商来源、683 个技能条目（677 个不同名称）和 580 个 MCP 端点。默认启用 Cursor，其余来源可在[官方来源](#官方来源)预览并按需下载。更新 Cursor 来源需要 Git，其余 8 个来源使用 GitHub API。

[选择与安装](#选择与安装) · [认证管理](#认证管理) · [管理 MCP 服务](#管理-mcp-服务) · [导入 GitHub 技能](#导入-github-技能) · [Vercel 下载页](#vercel-下载页)

**升级与迁移**　同一用户升级时沿用已有收藏、安装和历史记录。换电脑时可通过[备份与迁移](#备份与迁移)离线恢复技能，再重新配置凭据。退出 skillX 不会卸载技能。移动应用后请编辑并重新保存带认证的 MCP 服务，卸载前请先解绑或移除相关服务。

## 备份与迁移

从 v0.8.0 起，可以把 skillX 管理的全局和项目安装迁移到另一台 Mac，也可以在原设备恢复之前的备份。

1. **在原设备创建备份。** 打开「备份与迁移」，按需勾选历史版本和 MCP 配置。点击「创建备份」，设置至少 10 位的密码并保存 `.skillx` 文件。请使用独立的长密码并另行保管。skillX 不保存密码，遗失后无法解锁。
2. **复制到新设备。** 在目标设备安装同版本或兼容新版 skillX。通过你信任的方式传输备份。打开「备份与迁移 → 选择备份文件」，输入密码并预览。技能文件可离线恢复，无需先克隆原始仓库。
3. **指定项目目录。** 全局入口自动匹配当前用户目录。项目默认跳过，在预览页为每个项目选择新的根目录。源码网页版使用启动时 `--project` 指定的项目，迁移多个项目时可逐次导入。备份不包含项目源代码。
4. **确认恢复。** 默认合并收藏和来源、应用备份中的软件和技能更新偏好，保留本机已有版本。需要恢复较早版本时，勾选「将同来源的已有技能切换到备份版本」。当前版本会保留供回滚。确认前请核对整个清单，搜索仅筛选显示。预览有效期 15 分钟。
5. **检查环境。** 重新打开目标客户端。在「官方来源」启用尚未缓存的来源，在「GitHub 仓库」重新连接迁移的仓库。私有仓库需重新选择凭据。核对 MCP 地址、命令、参数和本机依赖，编辑并重新绑定所需凭据后再启用。可用「兼容性检测」检查运行条件。

| 数据 | 迁移方式 |
| --- | --- |
| 受管技能 | 包含已安装版本及其套件文件，可选历史版本。恢复时重建本机入口，不执行技能脚本。 |
| 收藏、来源与偏好 | 合并收藏与来源，已有来源设置优先。保存自定义仓库、分支、子目录和选中路径。仓库需重新连接后才能继续检查更新。 |
| MCP 服务 | 可选导入技能管理器登记的地址或命令和参数。恢复为停用状态，不直接改写客户端配置文件。同名服务保留本机版本。 |
| 排除项 | 钥匙串密钥、凭据绑定、外部安装、第三方客户端完整配置、项目源码、操作日志和未安装的来源目录缓存。 |

仅导入自己信任的备份。技能文件、脚本、私有仓库内容和 MCP 启动参数可能包含敏感信息。文件在本机通过 Web Crypto 使用 PBKDF2-SHA-256 和 AES-256-GCM 加密，损坏或密码不匹配时拒绝恢复。仅在本机处理备份，自动检查更新仍按各自的设置访问 GitHub。

单个压缩包上限 128 MiB，解压内容上限 384 MiB，最多 30,000 个文件（含清单）。超限时可先取消历史版本。当前文件指纹或入口异常时请先核对，避免丢失手动修改。切换失败时会尝试恢复已切换的入口，未引用的校验缓存可能保留在磁盘上。请保留原始备份，直至验证迁移结果。

![备份与迁移界面，使用测试安装记录](preview-backup.png)

## 技能更新

打开左侧「技能更新」管理由 skillX 安装的技能。同一个技能在不同位置有独立的版本和历史。外部安装的技能仍由原安装工具管理。

1. **检查更新**　桌面应用运行时默认每 24 小时自动检查一次，可在本页关闭。也可点击「立即检查」。源码网页版使用手动检查。只查询已安装、已启用且未锁定的来源。检查会缓存变更快照，不会自动切换安装版本。
2. **批量升级**　在「可升级」里按项目路径、来源或技能名筛选，勾选条目或全选，核对版本、指纹和安装位置后确认。确认后会同步相关来源的目录，只切换选中的安装入口。建议在目标客户端重新打开会话。
3. **版本回滚**　在「版本回滚」里选择本机保留的版本并确认。回滚无需联网，也会保留切换前的版本。旧版记录中可用的上一版本将自动纳入历史。回滚只恢复技能文件，不会撤销技能执行过的操作或修改客户端配置。

自动检查会向 GitHub 请求对应仓库和分支的提交号。私有仓库只使用导入时绑定的 GitHub 凭据，按原目录和已选路径检查。来源不可用、路径变化或技能被移除时，请核对「全部安装」与来源设置。仓库限流后可稍后重试，其他来源仍可使用。

切换前会核验当前文件与目标文件。入口被替换、文件遭手动修改或历史缓存缺失时会停止。批量写入出错会尝试恢复已切换的入口。快照与历史版本保存在本机的 `~/.local/share/skillX`，包括私有仓库内容，保留历史会占用磁盘空间。

![技能更新界面示例，使用模拟版本数据](preview-skills.png)

## 软件更新

桌面版在运行时默认每天检查一次 [free2way/skillx 最新正式版](https://github.com/free2way/skillx/releases/latest)。只向公开接口请求版本信息，不使用导入私有仓库的令牌，也不上传本机技能或配置。应用退出后没有常驻更新进程。

1. 点击右上角的向上箭头或菜单「skillX → 检查更新…」。可查看当前版本、上次检查时间和版本说明，也可关闭「每天自动检查更新」并保留手动检查。
2. 发现新版本后，保存工作，点击「一键升级并重启」。应用会下载对应的 Apple Silicon 安装包，检查 SHA-256、独立发布签名、应用标识、版本、架构、系统要求和 macOS 签名完整性。检查失败时保留现有安装。预发布版、降级和缺少签名的安装包不会自动安装。
3. 新副本准备好后，升级助手等待旧版退出，再在同一目录交换应用并启动新版。新版确认界面已加载后，旧副本会移到废纸篓。启动失败并退出时，助手会尝试恢复原版本。遇到启动超时且进程仍在运行时会保留两个副本，避免强制结束应用。备份目录位于应用所在文件夹下的 `.skillX-update-*`。

自动检查不会自行安装。安装目录只读、从磁盘镜像运行、macOS 权限受限或使用源码版时，请通过发布页手动更新。更新不会删除技能、凭据或项目配置。更新包使用 skillX 独立发布签名，尚无 Apple Developer ID 签名和公证。

![软件更新界面示例，使用模拟版本数据](preview-updates.png)

## 兼容性检测与修复

从技能详情点击「检测本机兼容性」，或打开侧栏「兼容性检测」。可用顶部搜索过滤技能，再用下拉菜单选择具体来源。右上角安装设置决定检查全局还是当前项目。「开始检测」会同时检查四个平台。切换技能或项目后请重新检测。

![兼容性检测](preview-check.png)

- **客户端识别**　在临时用户目录中还原当前目录版本的 `SKILL.md` 和链接布局。Codex 核对 [skills/list](https://developers.openai.com/codex/app-server/) 返回的名称、路径和启用状态，Claude Code 核对初始化返回的命令名，Antigravity 和 Cursor 尝试通过 `agy acp`、`cursor-agent acp` 获取可用命令。需要本机安装支持相应接口的 CLI。查找位置包括 `~/.local/bin`、Homebrew、系统命令目录及常见 Codex 应用路径。
- **检查边界**　检测会启动本机 CLI，不向模型发送任务，不提供现有登录凭据、项目配置或脚本。声明钩子或 MCP 服务的元数据会跳过客户端加载。部分命令行客户端可能自行联网、要求登录或不公开技能列表。此时显示认证要求或未验证。列表缺少名称也可能是技能禁止手动调用。已识别仅表示在临时环境中可发现，原有客户端配置、权限、模型行为及业务流程仍需用户核实。
- **安装与修复**　独立检查真实目录的链接和缓存指纹。点击平台卡片的「一键修复」会在所示路径安装缺少的技能、补齐列出的关联技能或恢复丢失的托管链接，并自动复检。项目共享入口会影响读取该目录的多个客户端。修复计划十分钟内有效，仅可使用一次。冲突、改动和版本差异需要手动核查。修复不会接管现有目录、安装客户端或代替用户登录。
- **依赖检查**　根据说明、辅助脚本扩展名及目录信息匹配常见工具，核对可执行文件和 MCP 配置名称。示例可能导致误报，非标准路径、语言包、版本和未声明的工具可能漏检。可在「MCP 服务」中另行测试连接。只在已安装 Homebrew 时为部分命令提供「安装工具」，确认后才会运行内置清单里的固定安装命令。Homebrew 会联网并更改本机软件，卸载技能不会撤销这些更改。

## 官方来源

![官方来源管理](preview-official.png)

首次启动默认只启用 Cursor。打开「官方来源」可离线预览全部来源并搜索中文简介。选中「启用来源」会从指定的 GitHub 仓库下载固定提交并核对条目与文件指纹。成功后点「浏览技能」选择需要安装的技能。启用来源本身不向任何客户端注册技能，也不会读取私有 GitHub 凭据。

| 厂商 | 仓库与固定版本 | 条目数 | 版本 |
| --- | --- | ---: | --- |
| Cursor | [cursor/plugins](https://github.com/cursor/plugins/tree/af458a9b16b38f5777f6961c27cd628910380dfa) | 124 | af458a9b |
| OpenAI | [openai/skills](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431) | 39 | 49f948fa |
| Anthropic | [anthropics/skills](https://github.com/anthropics/skills/tree/719bc4d770751e89b8937629f83a2f87bcdef070) | 19 | 719bc4d7 |
| Google Gemini | [google-gemini/gemini-skills](https://github.com/google-gemini/gemini-skills/tree/f4f25e3c8b55af599231b0a00f97dfd56d031cb2) | 6 | f4f25e3c |
| Vercel | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97) | 9 | 18e8440f |
| Cloudflare | [cloudflare/skills](https://github.com/cloudflare/skills/tree/632f781b4a1f889050af7dbf70e83375135ba1ad) | 25 | 632f781b |
| Supabase | [supabase/agent-skills](https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7) | 2 | c9be0e93 |
| Google | [google/skills](https://github.com/google/skills/tree/6b178b3d204f26def0ba36df99090e288b3ed469) | 245 | 6b178b3d |
| Microsoft | [microsoft/skills](https://github.com/microsoft/skills/tree/a50fc3f32c922763fef923d8ce4623fd5badbf73) | 214 | a50fc3f3 |

- 公开仓库的归属标识只表示 skillX 已核对仓库地址。厂商可能接收社区贡献，请检查具体技能的脚本、上游许可、数据访问与运行条件。
- 每个来源单独检查版本。点击刷新图标可查看新增、移除和内容变化，确认后替换目录。确认有效期 10 分钟。目录更新不会自动替换已安装的技能。锁形图标可锁定或解锁当前版本。停用会隐藏来源的技能并保留本地缓存，原安装仍可从「已安装」中卸载。已缓存的来源可离线重新启用。
- OpenAI 收录精选目录，Anthropic 排除示例模板。Google 的 7 个重复路径优先保留产品技能目录。微软的 2 个重复路径优先保留插件目录。只对微软官方扫描单独允许其 .github 下的指定技能路径，常规自定义导入保持原有限制。
- 同名条目在技能市场折叠，优先显示当前已安装的来源。详情页可以选择其他厂商，比较说明和工具要求。同名不代表内容相同，已有安装不会被覆盖。切换已安装来源需要先卸载原入口。同一批次不允许安装两个同名技能。仅启用 Cursor 时，124 个条目对应 122 个不同名称。
- 本版为新增的 559 个技能提供本地中文简介，未改写上游技能文件。后续新名称在中文简介补齐前显示原文摘要。详情页的兼容性标识根据脚本、命令行、MCP、凭据和客户端工具引用进行静态判断。「标准格式」表示未检测到特定限制，「需配置」提示检查依赖，「平台相关」或「部分能力」提示依赖客户端能力。该判断可能漏报或误报，不代表每个技能都在四个平台上完整运行过。
- 无法联网时，内置预览和已下载的技能仍可用。初次下载和检查更新受 GitHub 网络和 API 限额影响。下载失败时保留原有版本。

![比较同名技能](preview-variants.png)

## 认证管理

在「认证管理」添加、更新或删除凭据，也可在导入仓库和添加 MCP 服务时创建。桌面版通过 [macOS 钥匙串](https://developer.apple.com/documentation/security/keychain-services) 存放密钥，SQLite 只记录凭据名称、类型、地址、请求头名称和编号。保存后界面不显示密钥。删除本地凭据不会撤销服务商处的授权。

- **GitHub Token**　建议使用 [精细权限令牌](https://github.com/settings/personal-access-tokens/new)，只勾选需要导入的仓库，并授予 [Contents 读取权限](https://docs.github.com/en/rest/repos/contents#download-a-repository-archive-zip)。组织仓库可能还需管理员批准。
- **Bearer Token**　仅填写令牌本身。skillX 会自动添加 Bearer 前缀。
- **API Key**　选择请求头名称，如 `X-API-Key`，并单独输入密钥。
- MCP 密钥严格绑定一个 HTTPS 地址，不能跨路径或跨域复用。已绑定服务的密钥需先解绑才能删除。更新后请在客户端重新连接。没有内置 OAuth 登录及自动续期，需要 OAuth 时请使用对应客户端。

## 连接测试

编辑或添加时可以先测试，再确认写入。对 skillX 已登记的服务也可单独点「测试连接」。测试按 [MCP 生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) 发起初始化握手，显示耗时、协议版本和能力类别，不调用业务工具。成功仅代表本次握手通过，不能保证具体工具已获授权。

- 支持 [Streamable HTTP 和 stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)，兼容 HTTP 返回 JSON 或事件流。本机允许无认证 HTTP。HTTP 不跟随重定向。stdio 测试需二次确认，程序以当前用户权限在临时目录启动，仍可访问用户文件。请仅运行可信的程序，建议使用绝对路径，每行一个参数。
- 选择密钥后，客户端配置写入本机 stdio 程序路径与凭据编号。程序从钥匙串读取密钥，转发到绑定的 HTTPS 地址。适合常规请求和响应，不支持旧式 SSE 独立端点、服务端反向请求或长期独立事件订阅。没有凭据时直接写入客户端原生配置。
- 不要把密钥写进地址、命令、参数、凭据名称或项目文件。外部已有服务与被手动修改的服务受保护，不提供直接测试和覆盖。已包含查询参数的地址不支持导入。

![握手测试](preview-probe.png)

## 源码版启动

下载并解压[源码包](https://github.com/free2way/skillx/releases/download/v0.10.1/skillX-0.10.1-source.zip)，进入解压后的 `skillX` 目录。需要 Python 3.11 或更新版本。可在 macOS 双击「启动 skillX.command」，或在该目录执行以下命令。

```sh
python3 -B server.py --port 0 --open
```

请使用启动后的页面或终端打印的完整链接，直接打开端口首页没有会话权限。链接包含临时访问令牌，请勿分享。服务只监听 127.0.0.1，按 Ctrl+C 退出。未安装 PyObjC Security 时，凭据只保留到本次服务退出，可用于临时测试与私有仓库导入，不能持久绑定到 MCP 客户端。Linux 源码版请用 `--project` 指定项目目录，暂不提供 Windows 原生构建。

## 选择与安装

1. 在右上方选择安装位置。选择「共享目录 · 全局」供本机的 Codex 和 Antigravity 共用，也可选择单个平台。项目模式在 macOS 弹出目录选择器，可通过启动参数指定项目。
2. 在市场按名称、用途或插件查找，点开卡片查看来源、许可、工具要求和调用方式。点星号加入收藏。套件按实际来源分组。
3. 点「安装」或「多选」。核对实际文件位置与依赖后再确认。名称冲突时在确认页移除多余来源。对于部分已知的跨插件关联，确认页可一并加入。工具只检查已知依赖和文件路径，不保证每种环境都满足运行要求。
4. 新开对话。在 Codex 输入 `$fix-ci` 或在 Antigravity、Cursor、Claude Code 中输入 `/fix-ci` 等已安装技能。若客户端还没刷新，请重新打开客户端。
5. 「已安装」只管理当前所选位置。打开技能详情可卸载或回滚。原先独立安装的 pstack 中文版会显示为已安装并受到保护。其他已占用的同名路径也不会被覆盖。由其他位置注册的技能可切回相应位置管理。
6. 详情页和多选工具栏可以下载 ZIP。ZIP 内含选择的技能、来源清单及可获取的许可证，适合审阅或归档。换机请使用「备份与迁移」创建加密备份，普通 ZIP 不能导入恢复。单项导出的 ZIP 不一定包含所有跨目录依赖。

### 安装位置

| 目标 | 全局 | 项目根目录下 |
| --- | --- | --- |
| 共享目录 | `~/.agents/skills` | `.agents/skills` |
| Codex | `~/.codex/skills` | 选择项目共享目录 |
| Antigravity | `~/.gemini/config/skills` | 选择项目共享目录 |
| [Cursor](https://cursor.com/docs/context/skills) | `~/.cursor/skills` | `.cursor/skills` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `~/.claude/skills` | `.claude/skills` |

“共享目录”沿用 0.1 的双平台路径。部分客户端也会读取其他平台的目录。请留意同名提示。侧栏的绿点代表发现命令、应用或配置目录，不能证明客户端已经启动或登录。应用按默认路径管理，未读取自定义的客户端配置根目录。

```sh
python3 -B server.py --project /path/to/project --open
```

安装将插件资料缓存在 `~/.local/share/skillX/objects`，只为所选技能创建符号链接。请保留缓存，不要将指向本机的项目链接提交到公共仓库。收藏、管理记录和安装历史保存在本机 SQLite 数据库中。卸载只解除对应入口，保留缓存。用户替换过的入口不会被强制移除。

## 管理 MCP 服务

![MCP 服务目录](preview-mcp.png)

在「MCP 服务」中单独选择客户端及全局或项目范围，核对显示的配置路径。选择目录中的端点或点「添加服务」，预览单项配置后确认。可编辑、停用、恢复和移除 skillX 登记的服务。停用会从客户端配置中移除该项，并在本机保留参数，重新启用时写回。

| 客户端 | 全局 | 项目根目录下 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp/) | `~/.codex/config.toml` | `.codex/config.toml` |
| [Antigravity](https://antigravity.google/docs/mcp/) | `~/.gemini/config/mcp_config.json` | `.agents/mcp_config.json` |
| [Cursor](https://cursor.com/docs/context/mcp) | `~/.cursor/mcp.json` | `.cursor/mcp.json` |
| [Claude Code](https://code.claude.com/docs/en/mcp) | `~/.claude.json` | `.mcp.json` |

- 变更前的已有配置会完整备份至 `~/.local/share/skillX/backups`，文件权限为 0600。备份可能包含其他服务的敏感字段，请勿分享。需要恢复时请关闭对应客户端，核对备份时间和目标文件，再恢复所需内容。JSON 会重新缩进，不接受注释或重复键。TOML 仅更改带 skillX 标记的配置块。项目配置可能被纳入版本控制。

## 导入 GitHub 技能

![勾选 GitHub 技能](preview-github.png)

1. 打开「GitHub 仓库」，公开仓库可直接访问，私有仓库请在「访问方式」选择授权凭据。填写 `vercel-labs/agent-skills`、HTTPS 仓库地址或 GitHub 的 tree 目录链接。可填写分支或标签和子目录。分支名带斜杠时，请使用仓库地址并单独指定完整分支名。
2. 点「读取仓库」，核对提交、文件路径、脚本和许可，选中需要的技能。预览有效期为 15 分钟。确认后加入本地市场，再选择安装位置或下载 ZIP。
3. 在「我的来源」重新扫描可更新同一仓库、分支和子目录的清单。重新导入会用本次选择替换旧清单，已安装版本需在「技能更新」中确认升级。移除来源保留已安装入口，可在「已安装」中卸载。
4. 支持 github.com 公开和私有仓库，尚不支持自建 Enterprise 域名。桌面版通过 GitHub API 读取压缩包，认证令牌只发往 api.github.com，下载跳转只接受 codeload.github.com。压缩包不得超过 64 MiB 或 7 万个文件条目。源码版公开仓库使用 Git。导入识别 UTF-8 的 `SKILL.md` 和常规 `name`、`description` 元数据。每次最多扫描 600 个候选技能，最多处理 1 万个技能文件、48 MiB，Git 浅克隆本身可能更大。忽略符号链接和子模块。只保留选择的技能目录与可用的仓库许可，外部共享目录、特殊 YAML、Git LFS 和复杂插件可能需要手动适配。第三方指令、钩子和脚本按原文保留，安装前请审阅。

私有技能与历史版本缓存在本机，移除来源或卸载入口不会清空缓存。导出的 ZIP 含所选源文件和来源信息，分享前请核对权限。

## 同步与权限

在「官方来源」中检查 Cursor 更新会下载其官方仓库的最新标准技能、资料和 MCP 端点，重新生成本地快照。它不会升级已安装的技能或改写客户端 MCP 配置。如需改变自定义仓库的技能选择，请重新扫描并导入。新增 8 个来源按单个技能与仓库许可检测更新。Cursor 与自定义来源按插件内容指纹检测更新，同一套件的文件变动可能使多个技能提示可更新。打开「技能更新」选择更新，更新后可在已安装详情回切上个版本。若上游的 pstack 结构发生不兼容变化，构建会中止并保留原快照。

技能来自第三方。安装只注册技能，不执行脚本，不启用 Hooks，不连接 MCP，不写入凭据，也不自动安装自定义子代理、规则和自动化。启用前请审阅关联文件。某些工作流需要用户另行配置服务或使用 Cursor 专属能力。pstack 的技能已做中文适配，独立版已注册的角色可沿用。部分说明和脚本仍是英文。内置技能目录不含纯 MCP 插件、重复的 Claude Code 镜像及自动化内部技能。

## Vercel 下载页

[skillX 下载页](https://skillx-gilt.vercel.app/) 由 Vercel 托管。仓库根目录的 `vercel.json` 指定静态构建。页面从 GitHub Releases 分发安装包和源码。安装技能需要访问用户本机文件系统，云端下载页不会启动 `server.py`、读写本机技能或接收凭据。

**首次导入或重新创建 Vercel 项目时**，在 Settings → Build and Deployment 中将 Root Directory 留空（显示 `./`），将 [Framework Preset](https://vercel.com/docs/project-configuration/vercel-json#framework) 设为 Other。构建命令、安装命令和输出目录沿用仓库的 `vercel.json`，不用手动覆盖。保存后重新部署最新的 main 提交。

若日志显示 `PYTHON_ENTRYPOINT_NOT_FOUND` 或 `Cannot find module '/vercel/build/macos/site/build.mjs'`，请检查是否误选了用于构建桌面安装包的 `macos/` 目录。在允许构建时读取上层目录的项目中，默认构建命令也能从 `macos/` 找到下载页。建议仍使用仓库根目录，以便下载页文件变化时自动触发部署。

本地检查下载页和 Web 市场可运行 `node site/build.mjs`，再运行 `python3 -m http.server 8080 --bind 127.0.0.1 --directory site-dist`，本地静态服务请直接打开 http://127.0.0.1:8080/web.html 。线上地址 /web 由 Vercel 重写到 web.html。

### 自行部署账号服务

官方构建使用 skillX 的 Supabase 项目。自行部署时，请在独立项目依次应用 `supabase/migrations/` 下的 SQL，用自己的项目 URL 和 **publishable key** 替换 `web/supabase.ts` 、`supabase/functions/register/client.ts` 和 `supabase/functions/account/client.ts`。修改 `vercel.json` 和 `server.py` 的连接白名单，将两个函数中允许的官网来源改为实际域名，再部署 `register` 和 `account` 并重新构建两端。注册是登录前入口，网关关闭 JWT 校验，函数检查公开应用标识、请求格式和注册频率。管理密钥只通过函数的服务端环境读取。禁止把服务端密钥写入前端或提交到仓库。

要启用邮件功能，请在 [Resend](https://resend.com/domains) 验证发信子域名，创建仅限该域名的 Sending access 密钥。在 [Supabase Edge Function Secrets](https://supabase.com/dashboard) 保存 `RESEND_API_KEY` 和 `SKILLX_MAIL_FROM`（例如 `skillX <noreply@auth.example.com>`）。不要在 Vercel 或客户端暴露这些值。找回入口允许未登录访问，个人资料、改密、邮箱绑定和生成恢复码由服务端校验会话及相应的密码或验证码。

运行 `deno test --no-lock tests/account_mail_test.ts` 可离线测试验证码流程。在独立测试项目执行 `tests/library.sql` 和 `tests/recovery.sql` 可回滚验证两个用户的行级隔离。运行 `LIVE_ACCOUNT=1 node tests/account.mjs` 会在所配项目实际创建随机账号，测试后请清理该测试用户。

## 开发与测试

- `site/app/` 是独立的公开 Web 前端。运行 `npm ci` 和 `npm run build:web` 更新 `site/compiled/` 中的前端资源并构建站点。更新来源快照后先运行 `python3 -B site/index_files.py` 校验固定提交并生成文件索引。Vercel 仅使用已提交的前端资源和公开数据构建站点，不需要 Python。
- 在装有 Playwright Chromium 的环境中运行 `node tests/web.mjs` 验证浏览器选择、打包与桌面导入。设置 `LIVE_FILES=1` 可附加真实 OpenAI 文件下载验证。
- `clients.py` 与 `diagnostics.py` 实现客户端探测、依赖检查和修复。用 `python3 -B tests/check_clients.py` 在临时目录检查本机真实 CLI。
- official.py 维护厂商清单、固定版本与独立更新逻辑。data/official-index.json 存储预览路径和指纹，data/official-zh.json 存储中文简介。运行 python3 -B tests/verify_sources.py 可在临时目录联网核验所有新增来源并模拟注册、卸载，不执行技能。
- UI 的部分品牌图标来自 [LobeHub Icons](https://github.com/lobehub/lobe-icons)，随包附带 licenses/lobehub.txt。

- `skill_updates.py` 负责已安装来源检查、候选快照和多位置升级，`manager.py` 维护本地安装记录和版本历史。
- `catalog.py` 根据上游插件清单构建 `data/catalog.json` 、`data/skills.zip` 和 `data/mcp.json`。运行 `python3 -B catalog.py` 可从网络重新生成随包数据。普通用户可在官方来源中检查更新。
- `backup.py` 管理便携快照、路径映射、冲突预览和恢复。加密和解密由 `web/portable.ts` 在本机完成。
- `manager.py` 负责本地版本、校验、安装和卸载。`mcp.py` 处理服务配置和备份，`repositories.py` 处理仓库预览及选装。`server.py` 提供仅限本机访问的接口。
- `web/` 为 React 和 TypeScript 源码，运行 `npm ci` 和 `npm run build` 后刷新页面。
- `python3 -B -m unittest discover -s tests -v` 在临时目录测试安装、更新回滚、冲突和故障恢复。
- 在开发依赖安装完成后使用 `npx playwright-core install chromium` 和 `node tests/e2e.mjs` 进行浏览器回归。加上 `ONLINE=1 node tests/e2e.mjs` 可验证真实 GitHub 选装。测试使用临时 HOME，不改变当前用户安装。

skillX 自有代码沿用仓库的 [MIT 许可证](LICENSE)。第三方内容按各自许可提供。上游各插件许可保存在 data/skills.zip 对应的 LICENSE 文件中。pstack 的许可见 adapter/LICENSE，前端依赖许可见 licenses/。

## 桌面构建

使用 Xcode、Apple Silicon 和 Python 3.14。在本机磁盘创建独立虚拟环境。构建脚本生成 DMG 并检查签名与校验和。构建依赖版本见 `macos/requirements.txt`。

```sh
python3 -m venv /tmp/skillx-venv
/tmp/skillx-venv/bin/python -m pip install -r macos/requirements.txt
PYTHON=/tmp/skillx-venv/bin/python bash macos/build.sh
```

`desktop.py` 启动 AppKit 和 WebKit 窗口，`vault.py` 管理凭据，`transport.py` 实现 MCP 测试与转发。

使用 `python3 -B macos/source_zip.py` 生成不包含本机配置的源码包。

### 发布维护

`updates.py` 读取 [GitHub 最新正式版 API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)，只接受 `v主版本.次版本.修订号` 格式。维护者需在原签名 Mac 上用构建虚拟环境运行以下命令，确认签名和升级演练成功后再发布。

```sh
/tmp/skillx-venv/bin/python macos/sign_update.py skillX-0.10.1-macOS-arm64.dmg
python3 -B tests/verify_upgrade.py
```

构建和签名完成后，将同名的 `.dmg` 和 `.dmg.sig` 一起上传到对应版本的 GitHub Release，核对 GitHub 提供的 SHA-256 摘要再发布。源码包和校验清单单独上传。程序使用 `macos/update-public.pem` 校验 ECDSA P-256 签名，发布私钥只存在维护者登录钥匙串的 `skillX Release Signing v1` 项中。请妥善保管原签名身份。更换公钥将使旧客户端无法自动升级，需安排手动安装过渡。
