# Illini Solar Car Financial Dashboard V2 — 使用与数据规则总结

这份文档集中记录网站中原先显示的技术说明、计算口径和限制。网站日常页面保留指标、图表、筛选、记录及必要状态，不再重复显示这些长说明。本次仅调整呈现文字，不修改财务计算、同步脚本或原始 Google Sheets。

## 页面与数据来源

| 页面 | 数据来源 | 内容 |
| --- | --- | --- |
| Overview | Expenses_Imported、Budgets_Clean | 总预算、已记录支出、预算剩余、部门支出分布 |
| Expenses | Expenses_Imported；原始 Accounting 的 Spending Form | 采购记录、筛选、金额、部门、类别、详情、采购链接、原始记录及 CSV |
| Budgets | Budgets_Clean；原始 Accounting 的 Accounts | 正式预算明细、相关已记录支出、剩余预算、超预算项目 |
| Sponsorship | Sponsorship_Imported；原始 Sponsorship 的 Project E、Delos、Calypso | 现金与实物赞助、到账状态、项目与时间图表 |
| Vehicle Explorer | 经确认的 Vehicle_Mapping 及对应财务记录 | 真实车辆照片，以及有明确归属依据的预算和支出 |
| Data Management | 同步元数据与上述三张数据表 | 同步时间、记录数、历史、数据质量问题 |

## 支出口径

- Recorded Expenses 表示已记录支出，不等同于已经付款、完成结算或完成报销。
- Payment Method 只是来源中的付款方式，不能据此推定结算状态。只有可靠来源提供状态时才区分已付款或待报销。
- `NOT BOUGHT YET` 归为 Planned，不计入支出金额、交易数量和支出图表。相关记录仍可在 Data Management 查看。
- 一条费用可有多个 Category；金额和交易数量只计算一次。筛选多个分类不会复制交易。
- 负数调整按原符号保留，不取绝对值。正金额占比饼图不包含负数；图表旁保留简短 Credits 金额。
- 空白或无法解析的金额不当作零，不根据诸如 `104.76+tax` 的文字猜测税后金额。数字合计可能只覆盖可解析的记录，应结合数据质量检查使用。
- Time 保留原始时间含义，不自动解释成实际支付日期。无法识别日期的记录不进入时间图表，但仍保留在明细及适用总额中。

## 预算口径

- Total Budget / Current Approved Budget 使用 Accounts 的 **L 列 Official Reallocated**。
- 合并三个已核验资金期间的明细：SSC FA24（2–11 行）、SSC SP25（14–33 行）、SSC FA25（37–40 行）。不把汇总行再相加。
- J 列 Allocated、K 列 Working Reallocated 与 L 列分别保留，不能累加成总预算。
- 正式余额配对为 **L − M，对应 O 列 Official remaining**；N 列是另一套工作余额，不与 L 混配。
- 新版同步后，按费用中的期间专属预算类别与预算项目匹配。没有匹配或存在多个有效匹配时保持 Unassigned，不强行分配。
- Budget Remaining = 正式预算 − 唯一关联到预算明细的已记录支出。团队 Recorded Expenses 包括未匹配费用，因此两者的覆盖范围可能不同，不能直接用所有费用推算同一预算余额。
- 关联费用含无法解析金额时，对应余额显示 Data Pending，不把不完整余额当成准确数字。
- 旧数据快照缺少新增关联字段时，使用来源 Accounts Spent，并按正式预算重新配对余额。新版字段在运行新版同步脚本后生效。
- 资金期间代码不是已确认的财政年度边界。财政年度、预算部门及车辆归属仅采用可靠来源或人工维护的映射。

## 赞助口径

- Monetary 为现金赞助；In-Kind 为实物或非现金贡献，分别展示，不把 In-Kind 当成可支配现金。
- Total Monetary Sponsorship 包含不同来源状态的可解析 Monetary 金额，不等于已到账资金。
- Received、Pending、Unknown 分开统计。原表中明确的 Received / Recieved 拼写及首尾空格可规范化；`Recieved?`、Not Tracked、Unused、空白等保留 Unknown。
- Confirmed 是单独的核验维度，与 Received / Pending 可以重叠，不能把 Confirmed、Received、Pending 三项直接相加。
- Confirmed 需要人工 Verified 状态、证据链接、核验人和核验时间。Date Confirmed 或 LOI 复选框本身不足以认定已核验。
- Date Confirmed 用于来源确认日期趋势，不代表到账日期。缺失或无法识别的日期不进入时间图表。
- 同一赞助商跨项目或跨年度的多条贡献不自动删除。赞助商数量默认按规范化名称去重；明确的 Sponsor ID 可通过人工别名表关联。
- Monetary / In-Kind 的空白或不可解析值不推算成零；来源 Total 与分项不一致时列入质量检查，不自行填补差额。
- 当前同步范围为 Project E、Delos、Calypso，不代表赞助工作簿所有历史项目已全部纳入。

## 车辆与数据完整性

- 车辆照片与原有展示保留。费用车辆归属不根据年份、部门或项目名称推测。
- Vehicle_Mapping 需有 Confirmed 状态和依据。未明确分配的记录保持 Unassigned。
- 没有可靠车辆财务数据时显示 Data Pending，而不是 $0。不同车辆比较也遵循同样规则。

## 同步与访问

- 原始团队表只读；导入脚本更新自己的 Imported / Clean 表，不修改 Connor 的原表。
- 网站 Refresh 读取服务器保存的最近成功批次，不直接触发 Google Sheets 导入。
- 三类数据作为一批同步；验证或存储失败时保留上一成功批次。重复重试不追加同一批记录。
- Data Management 展示最近同步状态、时间、记录数及最近 50 次已记录尝试。历史记录从支持此功能的版本开始积累。
- 当前保留用户已批准的公开只读访问。写入仍需同步签名，配置页仍限所有者；密钥不能放在前端、表格单元格或消息中。
- 记录 ID 根据允许导入的内容生成。普通行位置变化可保留 ID；内容改变会产生新 ID，需要重新核验对应人工映射。
- 本次界面文字调整无需替换 Apps Script 或重新配置密钥。

## 网站保留的必要提示

保留连接失败、未同步、Data Pending、超预算金额、筛选无结果等直接影响使用的状态。字段规则、数据排除原因及技术解释集中在本文件；具体数据问题仍可在 Data Management 查看。

## 图表显示更新

圆环图金额统一移到图外的图例和合计行。Sponsorship Over Time 按月合并可解析的 Monetary 与 In-Kind，显示 Contribution Value，表示贡献价值而非现金到账额；其他现金/实物与状态指标不变。完全缺失的金额不显示为零，含无法解析分项的已知部分金额用星号标记，柱子悬停信息标注 partial。

## Sponsorship 页面布局更新

顶部只保留 Monetary Sponsorship、In-Kind Contributions、Received Monetary、Pending Monetary 四张指标卡。Confirmed 不再展示为主卡片；模型和核验字段保留。赞助商数量显示在明细表上方，未知到账状态的记录及金额放到 Data Management 数据质量区。

页面顺序为四张指标卡、整行 Sponsorship Over Time、紧凑的 Sponsorship by Project、日期与搜索筛选、明细表和 CSV 导出。两张赞助图统一按可解析 Monetary + In-Kind 汇总贡献价值，包含各来源状态，不代表全部为现金到账；来源 Total 不用于替代这两列。所有卡片和图表沿用明细表的日期和搜索筛选范围。

## 车辆展示调整

按最新要求取消车辆比较功能，包括选择框、Compare 按钮和比较结果区域。Overview 底部保留车辆照片卡片与详情入口，其他财务规则和数据不变。

## 车辆详情与 Overview 对齐

只有存在确认车辆归属的费用或预算记录时，车辆卡片才提供财务 Details 入口；没有这些记录时只显示照片、介绍和官方来源，不打开空的 Data Pending 弹窗。Overview 三张指标卡在桌面端均分整行，窄屏逐行排列，沿用统一的卡片高度和字体规格。
