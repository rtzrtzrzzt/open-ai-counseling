/**
 * MongoDB 单例连接（开源心理咨询最小索引集）
 */
const { MongoClient } = require('mongodb');

let client = null;
let db = null;

async function connectDB() {
  if (db) return db;

  const uri = process.env.MONGO_URI;
  if (!uri) {
    throw new Error('环境变量 MONGO_URI 未配置');
  }

  client = new MongoClient(uri, {
    maxPoolSize: 10,
    minPoolSize: 1,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    serverSelectionTimeoutMS: 10000
  });

  await client.connect();
  db = client.db();

  try {
    await db.collection('users').createIndex({ email: 1 }, { unique: true });
    await db.collection('psych_consultations').createIndex({ accountId: 1, status: 1 });
    await db.collection('ai_chat_messages').createIndex({ sessionId: 1, ownerId: 1 });
  } catch (e) {
    console.warn('[MongoDB] 索引创建跳过:', e.message);
  }

  console.log('[MongoDB] 已连接');
  return db;
}

function getDB() {
  if (!db) {
    throw new Error('数据库尚未连接，请先调用 connectDB()');
  }
  return db;
}

async function closeDB() {
  if (client) {
    await client.close();
    client = null;
    db = null;
    console.log('[MongoDB] 连接已关闭');
  }
}

module.exports = { connectDB, getDB, closeDB };
