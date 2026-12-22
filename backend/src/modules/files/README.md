# files · 附件管理

**数据表**：credential_files, renewal_task_files

**核心接口**：上传/预览/下载/软删除/文件头校验

**从原型的复用点**：原型 FileManager.vue + mockFile.js

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
