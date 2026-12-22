# import-export · 导入导出

**数据表**：import_batches

**核心接口**：模板/解析/校验报告/确认导入/脱敏导出

**从原型的复用点**：原型 ImportExport.vue + utils/excel.js

每个模块内部按 routes.js（路由+Zod校验）、service.js（业务规则）、repository.js（SQL）组织。
