# Sponsorship 同步 · 待审核，未部署

## 这次更新

把新建的 Sponsorship 工作表接到现有 Sponsorship 页面。沿用网站的配色、导航、卡片和表格样式，添加赞助人 / 类型 / 状态 / 关键词筛选、金额和日期排序、刷新按钮与同步时间。

四张汇总卡分别显示以下虚构测试结果；不会把四类金额相加称为收到的资金。

| 指标 | USD |
| --- | ---: |
| 已收到现金 | 5,000 |
| 待收到现金 | 3,000 |
| 已收到实物估值 | 1,500 |
| 待收到实物估值 | 800 |

月度图只统计 Received，使用 Received Date，现金与实物估值分开显示。显示所有有记录的收款月份；月份较多时横向滚动，不固定为半年。鼠标悬停可查看金额。表格、卡片、资金状态和图表使用同一组筛选后的记录。

所有赞助名称和金额都是 fictional test data；不使用真实赞助商标志。没有成功同步时显示 Data Pending，不回退到原来的演示赞助金额。

## 记录规则

工作表名为 Sponsorship，字段顺序如下（读取时按表头名称识别）：

`Sponsorship ID | Sponsor | Type | Status | Amount | Commitment Date | Received Date | Description`

- Type 只能为 Cash 或 In-kind。Status 只能为 Received 或 Pending，不能缺省或推测。
- Amount 是 USD 数字，最多两位小数；实物 Amount 为估计价值，绝不计为现金。
- Commitment Date 为承诺发生日，必填；Received Date 为实际到账或交付日，Received 必填，Pending 留空。
- 不接受未来发生的承诺或收款日期；收款日不能早于承诺日。
- 每笔贡献一个唯一的 Sponsorship ID。同一赞助人可以有多笔不同 ID 的贡献。
- Pending 到账后更新原行 Status 和 Received Date，保留原 ID，不额外复制整笔金额。
- 部分到账可拆成两个不同 ID 的记录，例如承诺 $1,000、到账 $600：Received $600 与 Pending $400；不能同时保留 Pending $1,000 再新增 Received $600。
- 这些是当前贡献记录；本次不增加历史审计日志。

## 后台与安全

- 新增 POST /api/sync/sponsorship 和 GET /api/sponsorship。
- 独立 D1 快照和请求回执表，不覆盖 Expenses 或 Budgets；只追加一条新增表迁移。
- 沿用既有专用同步密钥和经明确批准的 ChatGPT 读者名单，无需新建密钥或公开 Drive 文件。
- 继续使用 HMAC 签名、5 分钟时间窗口、重放请求去重、全量快照替换和原子写入。
- 验证日期、金额、ID、枚举、最多 1000 行 / 256 KiB，拒绝未知字段与实际数据标记。
- 重复重试不追加记录；旧快照或同时间冲突不能覆盖新快照，错误保留上次成功版本。
- 私有 API 响应禁止缓存；没有开放 CORS。未经授权访问返回 401/403，页面清空已显示的赞助数据和筛选名称。
- 页面显示后台最后接收成功时间和源导出时间。快照很久没有更新不代表触发器必然失效；触发失败需查看 Apps Script Executions。

## 已有功能

Expenses 和 Budgets 的接口、计算和 Google 脚本保留；这两页只更新了“哪些页面仍用旧演示数据”的说明。Overview、Vehicle Explorer 和 Data Management 本次不改；它们尚未统一接入全部同步数据。

## 批准上线后再做 Google 端配置

本文件和代码已准备好，但尚未部署。不要提前运行新脚本；当前线上版本还没有赞助接口。

1. 在原来的 Apps Script 项目新增 Sponsorship.gs，粘贴 google-apps-script/Sponsorship.gs 的完整代码。保留现有 Code.gs、Budgets.gs、脚本属性和触发器。只保留一份新代码，避免同名函数。
2. 手动运行 exportSponsorships，使用原学校账号授权。成功日志应为：Fictional sponsorship synchronization succeeded. Rows: 4。
3. 网站 Sponsorship → Refresh test data，核对四张卡 $5,000 / $3,000 / $1,500 / $800。
4. 添加 exportSponsorships / Head / From spreadsheet / On edit 触发器。由原账号安装；其他管理员不要重复安装。
5. 将 TEST-S001 的 Amount 从 5000 改成 5001，不手动运行脚本，等执行完成后刷新页面。只有 Cash received 应变成 $5,001。再改回 5000，确认恢复。
6. 需要同步整行增删时，可再添加 syncSponsorshipStructureChanges / Head / From spreadsheet / On change。该处理函数忽略 EDIT 和 FORMAT。

新脚本沿用 DASHBOARD_SYNC_URL，从 /api/sync/expenses 推导 /api/sync/sponsorship；无需添加新脚本属性，也不读写私人 Drive JSON。三个 On edit 触发器会在工作簿被人工编辑时分别导出各自工作表；预算与赞助导出在同一账号下排队，避免互相覆盖。Google 脚本/API/公式重算通常不触发人工编辑事件，错误和配额限制应在 Executions 中检查。

## 验证范围

自动测试覆盖四类金额分离、日期验证、Pending 转 Received、修改和删除、请求重试与旧版本防护、权限、失败保留、筛选和排序、图表日期归属、网页安全文本、Apps Script 字段和签名兼容性，以及现有 Expenses / Budgets 回归。

已通过 64 项自动检查、TypeScript、生产构建、HTML 标签结构检查和本地新增表迁移；没有执行线上迁移或部署。浏览器预览服务不可用，真实浏览器和手机视觉检查未完成；Google 端端到端测试要在批准上线后执行。
