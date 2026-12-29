-- 第一次启动时执行：网站自己会建 shop_ 开头的库（导入数据时先装进新库，核对好再换过去）
GRANT ALL PRIVILEGES ON `shop\_%`.* TO 'shop'@'%';
