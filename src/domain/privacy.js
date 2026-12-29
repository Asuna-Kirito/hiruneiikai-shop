/* 隐私政策的标准文本。按网站实际做的事写，改了收集内容、保存时间要跟着改。
   {mailDays} {keepDays} 显示时换成后台「下单规则」里的天数；繁体由简体自动转换 */
export const PRIVACY = `更新日期：2026 年 12 月 29 日

午睡委员会（下称“我们”）重视你的个人信息。这份政策说明我们收集哪些信息、用来做什么、保存多久，以及你怎样查看和删除它们。使用本网站，表示你已阅读并了解本政策。

一、概要
1. 不用注册，也不需要姓名、电话和地址就能下单。
2. 不投放广告，不出售你的信息，不拿它做用户画像。
3. 邮箱是选填的，订单结束 {mailDays} 天后自动删除。

二、我们收集的信息
1. 订单信息：你选的商品、数量、金额、展会、取件码、下单和取货时间。这是完成订单必须的。
2. 邮箱（选填）：用来发送取件码、找回订单、通知缺货或取消。不填也能下单。
3. 设备标记和网络来源标记：设备标记是随机生成的编号；网络来源标记由 IP 地址经加盐哈希得到，不能直接看出原来的 IP 地址。用来限制重复和恶意下单。
4. 反馈内容：你主动填写的问题描述和联系方式，以及当时的页面地址、浏览器型号和页面报错。
5. 运行日志：服务器会短期记录访问时间、IP 地址和访问的页面，用来排查故障和防范攻击。

我们不收集身份证件、银行卡、通讯录、精确位置，也不经手付款信息：现场取货时当面付款，网购在对应的平台完成。

三、我们怎样使用信息
1. 处理订单，核对取货，通知你订单的变化。
2. 帮你找回订单，答复你的反馈。
3. 统计制品的销量，决定下次带多少。
4. 保护网站安全，防止刷单和攻击。
超出以上用途时，我们会重新征得你的同意。

四、Cookie 和本地存储
我们只使用网站运行必须的存储：语言和特效的选择、购物车、你在这台设备上的订单、设备标记，以及方便断网时打开的页面缓存。没有第三方广告或跟踪 Cookie。你可以在浏览器设置里随时清除，清除后购物车和本机的订单记录会消失，订单本身不受影响，可以凭订单号找回。

五、共享、转让和公开
1. 我们不向任何第三方出售或出租你的个人信息。
2. 只有以下情况会提供必要的信息：为我们提供服务器、网络加速和邮件发送的服务商，只能按我们的要求处理；法律法规或有权机关依法要求；为保护你或他人的重大合法权益。
3. 我们不会公开披露你的个人信息。

六、保存地点和时间
1. 信息保存在我们租用的服务器上，服务器位于中国香港。
2. 邮箱：订单结束 {mailDays} 天后自动删除。
3. 订单记录：最多保存 {keepDays} 天，到期自动删除。
4. 操作日志和页面报错：最多保存 90 天。
5. 备份：为防止数据丢失会定期备份，备份里的旧数据随新备份替换而删除。

七、我们怎样保护信息
网站使用加密连接。后台按权限分级，帮忙的人只能看到自己负责的展会，取货员看不到邮箱。后台密码只保存加密后的结果，重要操作都有记录。互联网没有绝对的安全，如果发生信息泄露，我们会及时在网站公告里说明情况和补救办法，并按法律要求报告。

八、你的权利
1. 查看：凭订单号或邮箱可以随时查看你的订单。
2. 更正：取货之前可以自己修改订单，填错的邮箱可以联系我们删除。
3. 删除：可以要求我们提前删除邮箱或整笔订单。
4. 撤回同意：邮箱可以随时要求删除，不影响取货。
请通过页面底部的“反馈问题”告诉我们订单号和你的要求，我们会在 15 个工作日内处理。

九、未成年人
未满 14 周岁的用户，请在监护人陪同和同意下使用本网站，不要自行填写邮箱等个人信息。监护人发现孩子未经同意提供了信息，可以联系我们删除。

十、第三方网站
网站里有淘宝、拼多多、QQ、地图等链接。打开之后由对方按自己的隐私政策处理你的信息，请留意对方的说明。

十一、政策更新
我们可能会更新这份政策，新版会放在这个页面并修改更新日期。涉及收集范围、用途的重大变化，会在网站公告里提前说明。

十二、联系我们
对这份政策有疑问、意见或投诉，请通过页面底部的“反馈问题”联系我们，也可以到摊位当面告诉我们。`;

export const PRIVACY_EN = `Last updated: 29 December 2026

Nap Committee (“we”) takes your personal information seriously. This policy explains what we collect, why we collect it, how long we keep it, and how you can view or delete it. By using this website you confirm that you have read and understood this policy.

1. Summary
1) You can order without an account, and without giving a name, phone number or address.
2) We show no ads, sell no data and do not build profiles of you.
3) Email is optional and is deleted automatically {mailDays} days after your order is finished.

2. Information we collect
1) Order details: items, quantities, amount, event, pickup code, and the time of ordering and pickup. These are necessary to complete your order.
2) Email (optional): used to send your pickup code, help you find your order, and tell you about sold-out items or cancellations. You can order without it.
3) Device and network markers: the device marker is a random number. The network marker is a salted hash of your IP address, and the original address cannot be read from it directly. We use them to limit duplicate and abusive orders.
4) Feedback: the message and contact details you choose to give, together with the page address, browser model and page errors at that time.
5) Server logs: access time, IP address and the page visited are kept for a short time to fix faults and stop attacks.

We do not collect identity documents, bank cards, contacts or precise location, and we never handle payment details: you pay in person at the booth, or on the shopping platform you choose.

3. How we use information
1) To process orders, check pickups and tell you about changes to your order.
2) To help you find an order and to answer your feedback.
3) To count sales so we know how much to bring next time.
4) To keep the website secure and prevent fake orders and attacks.
We will ask for your consent again before using it for anything else.

4. Cookies and local storage
We only use storage the website needs to work: your language and effects settings, cart, the orders on this device, the device marker, and cached pages that open when you are offline. There are no third-party advertising or tracking cookies. You can clear this storage in your browser at any time. Your cart and the order list on this device will be gone, but the orders themselves are not affected and can be found again with the order number.

5. Sharing and disclosure
1) We do not sell or rent your personal information to anyone.
2) We provide necessary information only to service providers for hosting, network acceleration and email, who may process it only on our instructions; when required by law or a competent authority; or to protect the vital lawful interests of you or others.
3) We do not publish your personal information.

6. Where and how long we keep it
1) Information is stored on a server we rent in Hong Kong, China.
2) Email: deleted automatically {mailDays} days after the order is finished.
3) Order records: kept for up to {keepDays} days, then deleted automatically.
4) Activity logs and page errors: kept for up to 90 days.
5) Backups: made regularly to prevent data loss. Old data in backups is deleted as newer backups replace them.

7. How we protect it
The website uses an encrypted connection. Staff access is limited by role: helpers only see the events assigned to them, and pickup staff cannot see email addresses. Staff passwords are stored only in hashed form, and important actions are logged. No online service is perfectly secure. If a data breach happens, we will promptly explain it and what we are doing about it in our news, and report it as the law requires.

8. Your rights
1) Access: view your order at any time with the order number or email.
2) Correction: change your order yourself before pickup, or ask us to remove a wrong email address.
3) Deletion: ask us to delete your email or a whole order early.
4) Withdrawing consent: you can ask us to remove your email at any time. This does not affect pickup.
Send us the order number and your request through “Report a problem” at the bottom of the page. We will handle it within 15 working days.

9. Children
If you are under 14, please use this website together with, and with the consent of, your parent or guardian, and do not enter an email address or other personal information yourself. Parents or guardians who find that a child gave us information without consent can ask us to delete it.

10. Third-party websites
This website links to Taobao, Pinduoduo, QQ, map services and others. Once you open them, they handle your information under their own privacy policies.

11. Changes to this policy
We may update this policy. The new version will be posted on this page with a new date. We will announce major changes to what we collect or why in our news beforehand.

12. Contact us
For questions, comments or complaints about this policy, contact us through “Report a problem” at the bottom of the page, or talk to us at the booth.`;

export const PRIVACY_JA = `最終更新日：2026年12月29日

午睡委員会（以下「当サークル」）は、個人情報を大切に取り扱います。本ポリシーでは、収集する情報、利用目的、保存期間、確認や削除の方法を説明します。本サイトを利用された場合、本ポリシーをお読みになり、ご理解いただいたものとします。

1. 概要
(1) 会員登録は不要です。お名前・電話番号・住所がなくても注文できます。
(2) 広告の配信、情報の販売、プロファイリングは行いません。
(3) メールアドレスは任意です。注文の完了から {mailDays} 日後に自動で削除されます。

2. 収集する情報
(1) 注文情報：商品、数量、金額、イベント、受取番号、注文と受取の日時。注文の処理に必要です。
(2) メールアドレス（任意）：受取番号の送信、注文の確認、欠品やキャンセルのお知らせに使います。入力しなくても注文できます。
(3) 端末と接続元の目印：端末の目印はランダムな番号です。接続元の目印は IP アドレスをソルト付きでハッシュ化したもので、元の IP アドレスを直接読み取ることはできません。重複注文やいたずら注文を防ぐために使います。
(4) お問い合わせ：入力された内容と連絡先、そのときのページのアドレス、ブラウザの種類、ページのエラー。
(5) サーバーの記録：障害の調査と攻撃の防止のため、アクセス日時、IP アドレス、閲覧ページを短期間記録します。

身分証明書、カード情報、連絡先、正確な位置情報は収集しません。お支払いは会場での対面、または各通販サイトで行われ、当サークルが決済情報を扱うことはありません。

3. 利用目的
(1) 注文の処理、受取の確認、注文の変更のお知らせ。
(2) 注文の確認のお手伝いと、お問い合わせへの回答。
(3) 頒布数の集計と、次回の持ち込み数の検討。
(4) サイトの安全の確保、いたずら注文や攻撃の防止。
これ以外の目的で利用する場合は、あらためて同意をいただきます。

4. Cookie とローカルストレージ
サイトの動作に必要なものだけを使います。言語と演出の設定、カート、この端末での注文、端末の目印、オフラインでも開けるようにするためのページの保存です。第三者の広告や追跡の Cookie はありません。ブラウザの設定からいつでも削除できます。削除するとカートと端末内の注文一覧は消えますが、注文自体には影響せず、注文番号で確認できます。

5. 共有・提供・公開
(1) 個人情報を第三者に販売・貸与することはありません。
(2) 必要な情報を提供するのは、サーバー・通信の高速化・メール送信の事業者に当サークルの指示の範囲で処理を任せる場合、法令や権限のある機関の求めによる場合、ご本人や他の方の重大な権利利益を守る場合に限ります。
(3) 個人情報を公開することはありません。

6. 保存場所と期間
(1) 情報は、当サークルが借りている中国・香港のサーバーに保存されます。
(2) メールアドレス：注文の完了から {mailDays} 日後に自動で削除されます。
(3) 注文の記録：最長 {keepDays} 日間保存し、その後自動で削除されます。
(4) 操作記録とページのエラー：最長 90 日間保存します。
(5) バックアップ：データの消失に備えて定期的に作成します。古いデータは新しいバックアップと入れ替わる際に削除されます。

7. 安全のための対策
通信は暗号化されています。管理画面は権限ごとに分かれ、お手伝いの方は担当のイベントだけを閲覧でき、受取担当はメールアドレスを見られません。管理用のパスワードはハッシュ化した形でのみ保存し、重要な操作は記録しています。インターネットに絶対の安全はありません。万一漏えいが起きた場合は、状況と対応をすみやかにお知らせに掲載し、法令に従って報告します。

8. ご本人の権利
(1) 確認：注文番号またはメールアドレスで、いつでも注文を確認できます。
(2) 訂正：受取の前であれば注文を変更できます。誤って入力したメールアドレスは、ご連絡いただければ削除します。
(3) 削除：メールアドレスや注文の早めの削除を依頼できます。
(4) 同意の撤回：メールアドレスの削除はいつでも依頼できます。受取には影響しません。
ページ下部の「不具合を報告」から、注文番号とご希望をお知らせください。15 営業日以内に対応します。

9. 未成年の方
14 歳未満の方は、保護者の方と一緒に、同意を得たうえでご利用ください。メールアドレスなどの個人情報をご自身で入力しないでください。同意なく入力されたことに保護者の方が気づかれた場合は、ご連絡いただければ削除します。

10. 外部のサイト
タオバオ、拼多多、QQ、地図などへのリンクがあります。リンク先では、各社のプライバシーポリシーに従って情報が扱われます。

11. 本ポリシーの変更
本ポリシーは変更されることがあります。新しい内容はこのページに掲載し、更新日を改めます。収集範囲や利用目的に関わる重要な変更は、事前にお知らせに掲載します。

12. お問い合わせ
本ポリシーへのご質問、ご意見、苦情は、ページ下部の「不具合を報告」からご連絡ください。会場のスペースでも承ります。`;
