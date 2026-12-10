# 修改后同步（Expenses 虚构数据）

网站接口无需变化，密钥和三项脚本属性保持原值。

1. 备份当前 Code.gs，然后复制 google-apps-script/Code.gs 的完整新代码并保存。
2. 手动运行一次 installEditSyncTriggers，以原先的学校 Google 账号授权。
3. 此函数先测试一次实际同步；成功后创建授权的编辑和结构变更触发器，
   再移除本脚本中 exportDashboardData 的旧定时触发器。
   新触发器创建失败会回滚新建项并保留旧定时器；其他函数/其他表格的触发器不动。
4. 在 Google Sheet 的 Expenses 中修改一个测试金额，等待脚本运行，再点击网页
   Refresh test data。改回原金额也应触发同步。
5. 删除整行走结构变更触发器；清空单元格/粘贴多行走编辑触发器。
   不要在 Apps Script 中手动运行事件处理函数（它们需要编辑事件）。
6. Google 的脚本/API 修改、外部公式刷新不会触发人工编辑事件；仍可手动运行
   exportDashboardData。持续高频多人编辑受 Google 配额限制，失败在 Executions 中查看。
7. 网站后台接收后，Expenses 可见时每分钟检查，或手动 Refresh 立即读取后台快照。
   本变更不声称网页在单元格编辑瞬间推送刷新，也不声称每次事件均保证送达。
8. 触发器由安装者账户运行。其他管理员不应各自重复安装；
   当前账号看不到其他账号安装的触发器，交接时需在原账号中移除旧触发器。

参考：
- https://developers.google.com/apps-script/guides/triggers/installable
- https://developers.google.com/apps-script/guides/triggers/events
