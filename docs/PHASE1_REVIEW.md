# Phase 1 — 审阅及配置说明（尚未部署）

## 目前状态

现有线上站点未变。此分支/源码准备了 Workers 后端、D1 数据库迁移、
独立 Expenses 页面数据层和 Apps Script 代码。生产数据库、同步密钥、允许名单
均需要在你批准部署后正式配置；当前不是已运行的线上连接。

原始 HTML 的布局、CSS、导航和其他页面脚本保持不变。原来的 dist/index.html
保留在 Git 历史中作迁移前的对照；现在根路由使用 dashboard.html，dist 成为生成的构建目录。

## 读写接口

- POST /api/sync/expenses：Apps Script 发送签名 JSON。
- GET /api/expenses：只接受 Sites 已登录且在允许名单中的用户。
  可用 Site-scoped ID（EXPENSES_READER_IDS），或明确核实的 ChatGPT 登录邮箱
  （EXPENSES_READER_EMAILS）。邮箱来自平台认证的登录身份，不能由浏览器请求自行声明。
  不按学校域名授权；Google 脚本账号和 ChatGPT 登录邮箱不需要一致。
- 不增加跨域访问权限，不使用公开 Drive 下载链接。
- 虚构测试数据专用标记 dataMode 必须等于 fictional-test。
  这代表调用者声明，不是自动辨认真实数据的技术；不要接入真实财务资料。
- 专用同步密钥 EXPENSES_SYNC_SECRET 在服务端运行环境中存为 secret。
  Google Apps Script 的同一值存在 Script Properties 的 DASHBOARD_SYNC_SECRET。
  不使用 Google 密码、Google OAuth token 或 Sites 平台服务凭据代替它。
- 当前公开站点的其他演示页面仍公开；同步数据读取接口独立要求登录和名单。
  平台注入身份由 Sites 托管边界保证，不能绕开平台直接暴露 Worker。

## 同步安全和准确性

HMAC-SHA256 签名的内容为：毫秒时间戳、换行、request ID、换行、原始 JSON 字符串。
签名有效期 ±5 分钟，request ID 记录保留一天。相同签名请求的重试不会新增交易。
每次同步整体更新一个事务快照（包括删除和金额更正），不向历史账本追加。
数据库事务及源时间戳检查阻止过期请求覆盖较新的数据。
相同源时间戳配不同内容会被拒绝。失败保留上一份成功快照。
lastSuccessfulSync 是服务端成功接收时间，不是网页打开时间；
sourceUpdatedAt 是脚本导出时间。超过 30 分钟显示过期。

最多 1000 行、256 KiB。金额为非负 USD 数字，最多两位小数；
单笔及总额限 $1,000,000，计算使用整数美分，必须与 totalExpenses 一致。
Date 必须为有效 YYYY-MM-DD。未知字段、重复 ID、重复的无 ID 记录会被拒绝。
同名但确为两笔的记录应补不同 Transaction ID。缺少 ID 时生成内容指纹，
金额修改会改变此临时 ID；此阶段只用于快照，不能作为未来审计记录主键。
没有 Financial Status 不默认为 Paid；没有 Expense Category 不猜测分类。

## 批准后：网站侧配置（由开发者完成）

1. 用密码管理器/安全随机生成器创建一个 32 字节随机 base64url 密钥（43 字符）。
   不发到聊天，不提交 Git，不放浏览器代码。服务端配置 EXPENSES_SYNC_SECRET 为 secret。
2. 把经过你批准的 Site-scoped ChatGPT user IDs 配置进 EXPENSES_READER_IDS。
   第一位可以是你自己的站点账户；不要把 Google 邮箱或任何已登录者当作自动授权。
   站点 ID 与平台 account ID 不能互相替代。初次所有者配置可改为将明确确认的
   ChatGPT 登录邮箱放入 EXPENSES_READER_EMAILS。两类名单都为空时拒绝所有用户。
   以后添加团队用户需要先可靠地核实其身份，记录主键继续使用 Site-scoped ID。
3. 绑定 D1（DB），随批准的部署执行 drizzle/ 中的迁移，不在请求里建表。
4. 发布同一个 Site 的新版本，不改变现有访问受众。
5. 测试从外部服务写入和平台登录读取。只有虚构数据通过验收后再讨论真实数据。

## 批准后：Google Apps Script 侧配置（你完成）

先备份现有 Code.gs，然后将 google-apps-script/Code.gs 替换进去。
不要现在就替换并启用它：线上接收接口目前尚未部署。
在 Apps Script 左侧齿轮「项目设置」→「脚本属性」中添加：

| 属性名 | 你填写的值 |
| --- | --- |
| DASHBOARD_SYNC_URL | https://illini-solar-car-financial-dashboard.zxy1213141516.chatgpt.site/api/sync/expenses |
| DASHBOARD_SYNC_SECRET | 与服务端密钥完全相同的随机值，安全录入，不粘贴到源码 |
| DASHBOARD_JSON_FILE_ID | 现有私有 dashboard-data.json 文件的 ID（Drive 链接 /d/ 后的部分） |
| DASHBOARD_SPREADSHEET_ID | 可选；绑定到该表的脚本不填，独立脚本需要填 Sheet ID |

Sheet 保持 Expenses 标签页，必需列为 Date、Description、Amount、Subteam、Vehicle。
可选列：Transaction ID、Expense Category、Financial Status。
Amount 用数字单元格而非 "$2,500" 文本。Financial Status 只接受 Paid 或 Encumbered，
空白显示 Not provided。Sheet 时区用于日期格式，源更新时间用 UTC。
文件和 Sheet 共享均保持「受限」，检查父文件夹继承权限。
脚本能编辑者也能访问配置，务必只授予可信维护者脚本编辑权限。

手动运行一次 exportDashboardData，确认账户并批准 Sheets、Drive 和新增的外部网络请求权限。
不需要部署 Apps Script 为 Web App，不需要创建 Google API Key 或 Service Account。
工作区管理员如限制外部请求，需要管理员正常批准，不能绕过。
保留原来的 15 分钟 exportDashboardData 触发器，不重复创建第二个。
触发器使用创建者账户的权限，交接时要由接手账户重新建立触发器并授权。

## 验收步骤

1. 先运行 4 行虚构样例：Expenses 显示 4 行、$6,100.00（记录金额，不当作已付款总额）。
2. 修改一笔金额并再次导出：金额更新且仍为 4 行。
3. 删除一行并导出：记录减少；重复同步不累计。
4. 传错误密钥/金额合计/重复行：拒绝，并保留上一份成功数据。
5. 匿名读取 401、未授权账户 403、名单内账户可读；没有密钥不能写入。
6. Overview、Budgets、Sponsorship 和 Vehicle Explorer 保持原演示数据；
   它们的数字在此阶段不必与新的 Expenses 相同，页面有明确提示。
7. Apps Script 无需网站代码修改即可继续定期更新；网页打开或手动刷新读取新结果，
   在 Expenses 可见时还每分钟检查一次，切回标签页时重新检查。
8. Apps Script 日志仅记录成功、行数或通用错误，不记录交易/密钥/签名。

## 发布边界

此变更需要一次你明确批准的生产部署才能创建实际可用的接收接口。
在此之前不配置生产密钥、不执行生产迁移、不访问你的私有 Sheet 或 Drive 文件。

## 所有者的安全密钥交接

当前已获批准的配置流程增加 /sync-setup。此页面单独检查
EXPENSES_SETUP_EMAILS，普通 Expenses 读者不继承配置权限。
页面 HTML/JS 不含密钥；所有者点击复制按钮后，通过同源 POST 获取服务端秘密值，
用浏览器剪贴板粘贴到 Apps Script 的 DASHBOARD_SYNC_SECRET。
配置接口要求平台认证身份、明确的所有者邮箱、同源 Origin、JSON 请求，
禁用缓存和跨域访问。不要把该响应或密钥截图发到聊天。
EXPENSES_SYNC_SECRET 由安全随机生成器生成并保存在 Sites secret 中；
不会保存进仓库、Sheet、导出的 JSON 或 Apps Script 源码。
页面不会自动轮换密钥；避免脚本保存的值与网站不一致。

## 本地验证

后端与前端控制器共 18 项自动化测试通过，包括 SQLite 中执行实际迁移和 SQL、
4 行 $6,100 样例、搜索/筛选、签名、拒绝未授权读取、失败保留快照、
修改/删除/重复同步、HTML 文本安全，以及非 Expenses 源码保持不变。
TypeScript 检查、完整 Workers 构建、本地 D1 迁移通过。
托管预览 supervisor 当前不可用，所以还没有完成真实浏览器和线上 Apps Script
端到端验证；批准部署前应补充浏览器检查，部署后再做 Google 实际联调。
