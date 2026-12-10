# Budgets 同步更新 · 待审核，未部署

本次把你新建的 Budgets 工作表接到网站的 Budgets 页。线上网站继续保持当前版本，批准前不执行部署或修改线上数据库。

## 页面会有什么变化

- 保留现有配色、导航与卡片布局。每条预算单独显示 subteam、车辆、起止日期和金额。
- 可按 subteam、车辆、预算日期范围筛选；有 Refresh test data、后台最近同步时间与开销最近同步时间。
- 总预算、已确认付款、encumbrances、未知状态金额分开列示。
- 只有已同步 Expenses 中 subteam、车辆和日期范围匹配的记录参与对应预算计算。
- 拒绝同一 subteam / 车辆的重叠预算日期，避免重复归属；Shared / Unassigned 不分摊到各车。
- Overview、Sponsorship、Vehicle Explorer 的数据和逻辑保持原样；Expenses 同步接口兼容原脚本。Expenses 仅更新说明文字以准确标明哪些页面仍用原演示数据。

## 你的四条测试预算

| Subteam | Vehicle | 2026 年预算（USD） |
| --- | --- | ---: |
| Electrical | Argo | 4,000 |
| Mechanical | Brizo | 2,000 |
| Electrical | Calypso | 3,000 |
| Operations | Delos | 1,000 |
| 合计 | | 10,000 |

目前四条 Expenses 共 $6,100，尚未填写 Financial Status。本更新会显示这 $6,100 为未知状态；不会擅自记为 Paid。已付款总额、剩余预算与使用率会标为数据不完整 / Data Pending。对已导入记录的计算不代表原始账目已完整覆盖。

以后在 Expenses 中明确填写 Paid 或 Encumbered 并成功同步后，Budgets 会按相同后台记录计算。Paid 才计入 actual；Encumbered 单列。Remaining = Allocation − Actual；另列扣除 Actual 和 Encumbered 后的余额。实际超预算和承诺超预算分别提醒。

## 后台与安全

- 新接口 POST /api/sync/budgets、GET /api/budgets；预算独立存储，不覆盖 expense_snapshots。
- 沿用既有专用同步密钥和明确批准的 ChatGPT 读者名单；不新增公开文件、不更改 Google Drive JSON 权限。
- HMAC 签名、5 分钟窗口、请求去重、时间顺序保护、全量快照替换、原子写入。
- 只接受 fictional-test。金额使用整数美分计算；检查 ID、日期、重复项、重叠日期、金额精度、总额、最多 1000 行 / 256 KiB。
- 请求失败保留原有成功快照；未经授权读取返回 401/403，无 CORS 开放，私有响应禁止缓存。
- 预算为编辑触发快照，长时间未编辑不会单凭快照年龄认定预算连接失效。显示成功时间不保证触发器持续运行；错误需查看 Apps Script Executions。
- 未变更原 Expenses 页的 30 分钟 stale 提示逻辑；它仍可能因长时间未编辑提示数据较旧。

## 部署通过后，再逐步操作 Google Apps Script

不要提前运行新文件：当前线上还没有预算接口。

1. 保留现有 Code.gs。在同一 Apps Script 项目中新增一个脚本文件 Budgets.gs，复制 google-apps-script/Budgets.gs 的完整内容。只保留一份，避免同名函数。
2. 不改现有脚本属性、密钥或 Expenses 的 On edit 触发器。预算脚本自动从现有 DASHBOARD_SYNC_URL 推导 /api/sync/budgets。
3. 用原来的学校账号手动运行 exportBudgets，确认日志为 Fictional budget synchronization succeeded. Rows: 4。
4. 打开网站 Budgets 页，Refresh test data，确认 $10,000、四条预算、fictional 标签与同步时间。
5. 添加一个预算触发器：exportBudgets / Head / From spreadsheet / On edit。由同一账号安装，其他管理员不要重复安装。
6. 将 TEST-B001 的预算从 4000 改为 4001，等待执行完成，再刷新网页确认 $10,001。改回 4000 后确认 $10,000。不要手动运行导出函数来代替触发测试。
7. 如果需要同步整行插入或删除，再添加 syncBudgetStructureChanges / Head / From spreadsheet / On change；此处理函数忽略 EDIT 和 FORMAT，以免每次编辑重复发送预算。

两个 On edit 触发器会在此工作簿任何工作表被人工编辑时各自导出对应数据，这是简单且相互独立的设置；不做跨表自动写回。脚本/API/公式自动更新不属于人工编辑触发事件，可能需要手动导出或以后另接定时机制。Apps Script 触发器受 Google 配额和交付限制。

## 验证

已通过 45 项自动检查、TypeScript 检查、生产构建、HTML 标签结构检查与本地 D1 新增表迁移；未执行任何线上数据库迁移或部署。

自动验证覆盖：金额与匹配、未知状态、Paid / Encumbered、零预算、超支、共享费用、日期边界、重叠预算、重复请求、更新和删除、权限、签名、失败保留、页面筛选与登录状态、导出脚本字段及签名兼容性。另运行 TypeScript、生产构建和本地数据库迁移。

当前环境的浏览器预览服务不可用，所以没有完成真实浏览器与手机视觉检查。Google 端真实触发与线上预算端到端验收需要在批准部署后按上面的测试步骤完成。
