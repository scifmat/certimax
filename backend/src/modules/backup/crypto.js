// 备份可选加密：AES-256-GCM + scrypt 口令派生，口令来自环境变量、不入库。
// 文件格式：MAGIC(6) | version(1) | salt(16) | iv(12) | tag(16) | ciphertext。
import crypto from 'node:crypto'
import fs from 'node:fs'
import { Err } from '../../utils/response.js'

const MAGIC = Buffer.from('CMBAK1', 'ascii')
const VERSION = 1
const HEADER = MAGIC.length + 1 + 16 + 12 + 16

export function isEncrypted(file) {
  try {
    const fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(MAGIC.length)
    const n = fs.readSync(fd, buf, 0, MAGIC.length, 0)
    fs.closeSync(fd)
    return n === MAGIC.length && buf.equals(MAGIC)
  } catch { return false }
}

function deriveKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 })
}

export function encryptFile(input, output, passphrase) {
  if (!passphrase) throw Err.validation('未设置备份加密口令 CERTIMAX_BACKUP_PASSPHRASE')
  const salt = crypto.randomBytes(16)
  const iv = crypto.randomBytes(12)
  const key = deriveKey(passphrase, salt)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const buf = fs.readFileSync(input)
  // 直接传 Buffer：迭代 Buffer 得到的是字节数字，cipher.update(number) 会抛错
  const ciphertext = Buffer.concat([cipher.update(buf), cipher.final()])
  const tag = cipher.getAuthTag()
  const header = Buffer.concat([MAGIC, Buffer.from([VERSION]), salt, iv, tag])
  fs.writeFileSync(output, Buffer.concat([header, ciphertext]), { mode: 0o600 })
}

export function decryptFile(input, output, passphrase) {
  if (!passphrase) throw Err.validation('备份已加密，请设置 CERTIMAX_BACKUP_PASSPHRASE')
  const data = fs.readFileSync(input)
  if (data.length < HEADER) throw Err.validation('加密备份文件头不完整')
  let offset = 0
  const magic = data.subarray(offset, offset + MAGIC.length); offset += MAGIC.length
  if (!magic.equals(MAGIC)) throw Err.validation('不是 CertiMax 加密备份格式')
  const version = data[offset++]
  if (version !== VERSION) throw Err.validation(`不支持的备份加密版本：${version}`)
  const salt = data.subarray(offset, offset + 16); offset += 16
  const iv = data.subarray(offset, offset + 12); offset += 12
  const tag = data.subarray(offset, offset + 16); offset += 16
  const key = deriveKey(passphrase, salt)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  let plain
  try {
    plain = Buffer.concat([decipher.update(data.subarray(offset)), decipher.final()])
  } catch {
    throw Err.validation('解密失败：口令错误或备份文件已损坏')
  }
  fs.writeFileSync(output, plain, { mode: 0o600 })
}
