/**
 * 统一 API 响应格式 { success, data, message }
 */
function success(res, data = null, message = 'ok') {
  return res.json({ success: true, data, message });
}

function fail(res, message = '操作失败', statusCode = 400) {
  return res.status(statusCode).json({
    success: false,
    data: null,
    message
  });
}

function serverError(res, err) {
  console.error('[ServerError]', err);
  return res.status(500).json({
    success: false,
    data: null,
    message: '服务器内部错误'
  });
}

module.exports = { success, fail, serverError };
