// 密钥自检验证：有密文时用错误密钥应拒绝启动；正确密钥通过。
// 用法：CERTIMAX_DATA_DIR=<dir> CERTIMAX_MASTER_KEY=<base64|wrong> node vault-key-check.mjs
import { getDb, closeDb } from '../../src/db/index.js'
import { assertVaultIntegrity } from '../../src/utils/crypto.js'

const scenario = process.argv[2] || 'ok' // ok | wrong
try {
  const db = getDb()
  assertVaultIntegrity(db)
  if (scenario === 'wrong') {
    console.log('FAIL 错误密钥竟然通过自检')
    closeDb(); process.exit(1)
  }
  console.log('OK  正确密钥自检通过')
  closeDb(); process.exit(0)
} catch (e) {
  if (scenario === 'wrong') {
    console.log('OK  错误密钥被拒绝:', e.message.slice(0, 60))
    process.exit(0)
  }
  console.log('FAIL 正确密钥被拒绝:', e.message)
  process.exit(1)
}
