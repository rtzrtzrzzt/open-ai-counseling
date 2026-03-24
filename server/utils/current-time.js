/**
 * 北京时间字符串，注入 AI system 提示
 */
function getCurrentTimeString() {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const parts = formatter.formatToParts(now);
  const date = {};
  parts.forEach((p) => {
    date[p.type] = p.value;
  });
  const str = `${date.year}年${date.month}月${date.day}日 ${date.hour}:${date.minute}:${date.second} 北京时间 (UTC+8)`;
  return `当前时间：${str}`;
}

module.exports = { getCurrentTimeString };
