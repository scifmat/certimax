// 敏感信息加密：AES-256-GCM，每条记录独立 12 字节 IV + 16 字节认证标签。
// 主密钥来自环境变量或本地密钥文件，不入库、不随备份分发。
import crypto from 'node:crypto'
import fs from 'node:fs'
import { config } from '../config/index.js'

let masterKey = null

export function loadMasterKey() {
  if (masterKey) return masterKey
  if (config.masterKeyB64) {
    const buf = Buffer.from(config.masterKeyB64, 'base64')
    if (buf.length !== 32) throw new Error('CERTIMAX_MASTER_KEY 必须是 32 字节的 base64 编码')
    masterKey = buf
    return masterKey
  }
  if (fs.existsSync(config.masterKeyFile)) {
    masterKey = Buffer.from(fs.readFileSync(config.masterKeyFile, 'utf-8').trim(), 'base64')
    if (masterKey.length !== 32) throw new Error('主密钥文件格式错误（应为 32 字节 base64）')
    return masterKey
  }
  // 首次生成密钥文件
  masterKey = crypto.randomBytes(32)
  fs.writeFileSync(config.masterKeyFile, masterKey.toString('base64'), { encoding: 'utf-8', mode: 0o600 })
  try { fs.chmodSync(config.masterKeyFile, 0o600) } catch { /* Windows 忽略 */ }
  return masterKey
}

export function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex')
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url')
}

// AES-256-GCM：每条记录独立 12 字节 IV + 16 字节认证标签；AAD 绑定凭证编号+敏感类型，防止密文被挪用到别处。
export function encryptSecret(plainText, credentialId, secretType) {
  const key = loadMasterKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(`${credentialId}|${secretType}`, 'utf-8'))
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf-8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return { encrypted, iv, authTag }
}

export function decryptSecret(encrypted, iv, authTag, credentialId, secretType) {
  const key = loadMasterKey()
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(Buffer.from(`${credentialId}|${secretType}`, 'utf-8'))
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf-8')
}

// 启动自检：存在密文但密钥缺失/解密失败时抛错，拒绝启动。db 由调用方注入，避免循环依赖。
export function assertVaultIntegrity(db) {
  if (!db) return
  const rows = db.prepare('SELECT id, credential_id, secret_type, encrypted_value, iv, auth_tag FROM credential_secrets').all()
  if (!rows.length) return
  loadMasterKey()
  for (const r of rows) {
    try {
      decryptSecret(r.encrypted_value, r.iv, r.auth_tag, r.credential_id, r.secret_type)
    } catch {
      throw new Error(`敏感信息完整性校验失败（记录 #${r.id}）：主密钥缺失或不匹配，服务拒绝启动`)
    }
  }
}
