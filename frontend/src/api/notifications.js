// 站内通知接口。
import request from '@/utils/request'
export const notificationsApi = {
  unreadCount: () => request.get('/notifications/unread-count'),
  recent: () => request.get('/notifications/recent'),
  list: (params) => request.get('/notifications', { params }),
  read: (id) => request.post(`/notifications/${id}/read`),
  readAll: () => request.post('/notifications/read-all')
}
