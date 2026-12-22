// 凭证保险库接口封装。
import request from '@/utils/request'

export const vaultApi = {
  list: (credentialId) => request.get(`/vault/credential/${credentialId}`),
  save: (credentialId, secretType, value) => request.put(`/vault/${credentialId}/${secretType}`, { value }),
  remove: (credentialId, secretType) => request.delete(`/vault/${credentialId}/${secretType}`),
  view: (credentialId, secretType, confirmPassword) =>
    request.post(`/vault/${credentialId}/${secretType}/view`, { confirmPassword })
}
