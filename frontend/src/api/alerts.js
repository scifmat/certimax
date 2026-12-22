// 预警规则配置与手动触发接口。
import request from '@/utils/request'
export const alertsApi = {
  config: () => request.get('/alerts'),
  saveRules: (data) => request.put('/alerts/rules', data),
  run: () => request.post('/alerts/run'),
  runs: () => request.get('/alerts/runs')
}
