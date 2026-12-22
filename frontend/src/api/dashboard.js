// 工作台聚合接口。
import request from '@/utils/request'
export const dashboardApi = { overview: () => request.get('/dashboard') }
