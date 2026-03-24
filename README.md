# Open AI Counseling

面向**自托管**场景的开源 Web 应用：**AI 辅助心理咨询对话**，强调「**一个咨询项目、多次独立对话、跨对话结构化记忆**」。后端为 Node.js（Express）+ MongoDB，前端为 Vue 3 + Vite；大模型通过 [Ofox](https://ofox.ai) 的 **OpenAI 兼容 Chat Completions** 接口调用（也可自行改写 `server/services/ofox.js` 对接其他兼容网关）。

本项目从完整健康管理产品中**仅抽取心理咨询与多轮记忆机制**，不包含小程序、微信登录、健康体征、社区、商城等业务，便于他人学习、二次开发或在内网部署试验。

---

## 重要声明（请务必阅读）

- 本软件**不是**医疗器械，**不**提供医疗诊断或治疗建议。
- AI 对话**不能替代**持证心理咨询师、精神科医生或危机干预服务。若你或他人有自伤/伤人风险，请立即联系当地紧急服务或专业援助热线（例如北京心理危机研究与干预中心 010-82951332、全国心理援助热线 400-161-9995 等，以当地最新公布为准）。
- 部署者需自行承担合规责任（隐私政策、用户协议、数据跨境与留存等），本仓库不提供法律意见。

---

## 这个项目解决什么问题

许多「AI 聊天」产品只有**单条长会话**，上下文靠窗口堆叠，缺少：

- **咨询维度**：用户可能同时进行多个议题（如「工作压力」与「家庭关系」），需要**多个咨询项目**分别沉淀。
- **小节边界**：单次咨询往往有「聊到一段落」的时刻，需要**结束本轮**并生成摘要，而不是无限拉长同一条 thread。
- **可延续的记忆**：新开的对话应能利用**过往摘要与档案字段**，减少重复提问，而不是每次从零开始。

本仓库实现了一套**明确的数据模型与 API**：**咨询项目（Consultation）** 下挂多条 **`psych_*` 会话**，每轮对话消息落库；结束单轮时用模型生成**结构化摘要**并合并进项目级 **profile**；结束项目时可生成**整体评价**。前端提供注册登录、项目列表、会话列表与流式聊天页，可直接跑通闭环。

---

## 核心机制说明（给开发者与部署者）

### 三个层次

| 层次 | 含义 | 存储要点 |
|------|------|----------|
| **用户** | 邮箱注册，JWT 鉴权 | `users` 集合 |
| **咨询项目** | 用户创建的「一条咨询线」，状态可为进行中 / 已结束 | `psych_consultations`：`profile`、多段 `sessions`、可选 `projectEvaluation` |
| **单次对话（会话）** | 项目内一次连续聊天，会话 ID 形如 `psych_时间戳_随机串` | 元数据在项目文档的 `sessions[]` 中；**消息正文**在 `ai_chat_messages`（按 `sessionId` + `ownerId`） |

### 「跨对话记忆」从哪里来

不是简单把历史消息全塞进模型，而是：

1. **结束单次对话**时，用模型从当轮消息生成摘要，并抽取/更新 `profile` 中字段（如当前困扰、程度、目标、风险等，以实际 API 为准）。
2. **开始新会话或拉取会话**时，后端拼接 **`consultationContext`** 文本：包含当前 `profile`、各轮已结束会话的摘要、以及可选的「心理健康档案」集合（若库中无数据则为空，不影响运行）。
3. **流式聊天**时，将该上下文与「心理咨询师」系统提示一起交给模型，并**把用户句与助手回复写入当前 `psych_*` 会话**对应的消息集合。

因此：**记忆 = 项目档案 + 分轮摘要 + 当前会话消息**，适合「多次约谈、逐步深入」的产品形态。

### 与通用 AI 聊天的关系

- 本仓库**单独提供** `POST /api/ai-psych/message-stream`，仅允许已在项目中登记的 **`psych_*` 会话**，避免与普通聊天混用。
- 未引入原单体应用中超大路由（如完整版里与健康报告、工具调用强耦合的聊天模块），以降低开源仓库的维护成本。

---

## 功能一览

- **账号**：邮箱 + 密码注册与登录，JWT 保存在浏览器本地存储（可按需改为 HttpOnly Cookie 等更安全方案）。
- **咨询项目**：列表、新建、删除；项目维度标题与状态（进行中 / 已结束）。
- **项目内多轮对话**：新建会话、进入聊天、只读查看已结束会话、删除单轮对话。
- **结束单次对话**：提交当轮消息列表，服务端生成摘要并更新项目档案与会话元数据，可生成会话标题；必要时生成项目标题。
- **结束整个项目**：在已有摘要的前提下可生成**项目评价**（纯文本，供用户回顾）。
- **流式回复**：SSE（`event: chunk` / `status` / `done` / `error`），前端用 `fetch` + `ReadableStream` 解析，支持中止当前生成。

---

## 技术栈

| 部分 | 选型 |
|------|------|
| 运行时 | Node.js 18+ |
| 后端框架 | Express 5 |
| 数据库 | MongoDB 4.4+（官方 `mongodb` 驱动） |
| 认证 | `jsonwebtoken` + `bcryptjs` |
| AI | HTTPS 调用 Ofox（`server/services/ofox.js`） |
| 前端 | Vue 3、Vue Router、Vite 5 |

---

## 仓库结构

```text
open-ai-counseling/
├── README.md                 # 本说明
├── LICENSE                   # MIT
├── .gitignore
├── server/                   # 后端
│   ├── app.js                # 入口：路由挂载、生产静态资源
│   ├── package.json
│   ├── .env.example
│   ├── config/db.js          # Mongo 连接与索引
│   ├── middleware/auth.js    # JWT
│   ├── routes/
│   │   ├── auth.js           # 注册 / 登录 / 当前用户
│   │   ├── psych-consultation.js
│   │   └── psych-stream.js   # 心理咨询专用 SSE
│   ├── services/ofox.js      # 大模型 HTTP 客户端
│   ├── data/counselor-prompt.js
│   └── utils/
└── web/                      # 前端
    ├── package.json
    ├── vite.config.js        # 开发代理 /api -> 后端
    ├── .env.example
    └── src/
        ├── api/client.js
        ├── router/
        └── views/            # 登录、注册、列表、项目详情、聊天
```

---

## 环境要求

- Node.js **18+**
- MongoDB **4.4+**（本地或云托管均可）
- 可访问的大模型 API（默认配置为 Ofox，需 API Key）

---

## 快速开始（本地开发）

### 1. 配置后端环境变量

```bash
cp server/.env.example server/.env
```

编辑 `server/.env`，至少填写：

- `MONGO_URI`
- `JWT_SECRET`（请使用足够长的随机字符串）
- `OFOX_API_KEY`

### 2. 安装依赖并启动后端

```bash
cd server
npm install
npm run dev
```

默认监听 `http://0.0.0.0:3000`。健康检查：`GET http://localhost:3000/health`。

### 3. 安装依赖并启动前端

```bash
cd web
npm install
npm run dev
```

开发模式下，Vite 会把 **`/api` 代理到 `http://127.0.0.1:3000`**（见 `web/vite.config.js`）。浏览器打开终端里提示的本地地址（常见为 `http://localhost:5173`）。

### 4. 生产构建（可选）

```bash
cd web && npm install && npm run build
cd ../server && npm install
NODE_ENV=production node server/app.js
```

当 `NODE_ENV=production` 时，若存在与 `server` **同级**的 `web/dist`，`server` 会尝试托管该静态目录，便于单域部署。也可改用 Nginx 托管前端静态资源，并将 `/api` 反向代理到 Node。

**生产环境前端环境变量**：复制 `web/.env.example` 为 `web/.env`，设置 `VITE_API_BASE` 为用户访问的**站点根 URL**（**不要**末尾斜杠，**不要**在变量里单独写 `/api`），例如 `https://yourdomain.com`。前端请求路径已写为 `/api/...`。

---

## 自部署配置清单

| 位置 | 变量 / 项 | 说明 |
|------|-----------|------|
| `server/.env` | `MONGO_URI` | MongoDB 连接串，内含数据库名 |
| `server/.env` | `JWT_SECRET` | 签发与校验 JWT 的密钥 |
| `server/.env` | `JWT_EXPIRES_IN` | 可选，默认 `7d` |
| `server/.env` | `OFOX_API_KEY` | 大模型服务密钥 |
| `server/.env` | `OFOX_MODEL` | 可选，模型 ID |
| `server/.env` | `APP_NAME` | 可选，写入咨询师提示词中的产品名称 |
| `server/.env` | `PORT` | 可选，默认 `3000` |
| `web/.env`（生产） | `VITE_API_BASE` | 用户浏览器访问的站点根地址 |
| 运维 | HTTPS、反向代理、防火墙 | 生产环境强烈建议使用 HTTPS；仅将必要端口暴露公网 |

**请勿**将真实 `server/.env` 或任何密钥提交到 Git。仓库内仅保留 `.env.example` 作模板。

---

## API 概要

除特别声明外，业务接口需在请求头携带：`Authorization: Bearer <token>`。

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/auth/register` | 邮箱注册，返回 `token` 与用户信息 |
| POST | `/api/auth/login` | 邮箱登录 |
| GET | `/api/auth/me` | 当前登录用户 |
| POST | `/api/psych-consultation` | 新建咨询项目 |
| GET | `/api/psych-consultation/list` | 项目列表 |
| GET | `/api/psych-consultation/:id` | 项目详情（含会话列表） |
| POST | `/api/psych-consultation/:id/session/start` | 新建一轮对话，返回 `sessionId`、`consultationContext` |
| GET | `/api/psych-consultation/:id/session/:sessionId` | 会话消息与上下文 |
| POST | `/api/psych-consultation/:id/session/:sessionId/end` | 结束本轮，body 含 `messages` |
| POST | `/api/psych-consultation/:id/end` | 结束整个项目 |
| DELETE | `/api/psych-consultation/:id` 等 | 删除项目或单轮会话 |
| POST | `/api/ai-psych/message-stream` | **SSE** 流式对话，body 含 `sessionId`、`content`、`consultationContext` |

流式响应为 `text/event-stream`，事件类型包括 `chunk`、`status`、`done`、`error`。

---

## 定制与扩展建议

- **更换模型供应商**：修改 `server/services/ofox.js` 中的 `host` / `path` 与鉴权方式，确保仍兼容 OpenAI 风格的 `chat/completions` 与流式 SSE。
- **调整咨询师人设**：编辑 `server/data/counselor-prompt.js`，或通过 `APP_NAME` 微调品牌展示文案。
- **可选心理健康档案**：`psych-consultation` 路由会尝试读取 `mental_health_profiles` 集合；若无对应管理界面，集合为空即可，逻辑仍成立。

---

## 安全与隐私提示

- 默认将 JWT 存于 `localStorage`，请仅在 **HTTPS** 站点使用，并注意 XSS 风险；高安全场景可改为服务端会话或 HttpOnly Cookie。
- 对话与档案存储在你自建的 MongoDB 中，请做好**备份、访问控制与审计**。
- 向第三方模型 API 发送用户内容前，建议在隐私政策中告知用户，并评估数据出境与留存条款。

---

## 常见问题

**Q：没有微信小程序能否使用？**  
可以。本项目为纯 Web，不依赖微信生态。

**Q：是否必须同时使用 Ofox？**  
不必须。默认代码对接 Ofox；你可 fork 后改写 `ofox.js` 指向其他兼容接口。

**Q：上传 GitHub 前要 `npm install` 吗？**  
不必。提交 `package.json` 即可；使用者克隆后自行 `npm install`。不要提交 `node_modules`。

---

## 推送到 GitHub（命令行方式）

```bash
cd open-ai-counseling
git init
git add .
git commit -m "chore: initial open source AI counseling web"
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git branch -M main
git push -u origin main
```

也可在 GitHub 网页上使用 **Upload files** 上传（注意不要包含 `node_modules` 与 `.env`）。

---

## 许可证

[MIT](LICENSE)
