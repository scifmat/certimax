// 引用数据接口：登录即可读（无额外功能权限），仅返回最小字段并按数据范围过滤。
import { Router } from 'express'
import { ok } from '../../utils/response.js'
import * as service from './service.js'

const router = Router()
router.get('/users', (req, res) => ok(res, service.refUsers(req.user)))
router.get('/departments/tree', (req, res) => ok(res, service.refDepartmentTree(req.user)))
router.get('/config', (req, res) => ok(res, service.refPublicConfig()))
export default router
