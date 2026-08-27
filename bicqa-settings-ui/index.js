// bicqa-settings-ui —— Host 半（占位插件）
// 实际能力在浏览器半（./client.js）：注册 settings.plugin.item 卡片，key 为 bicqa。
// Host 半只需是合法 Cordis 插件（loader 行挂载 + client-modules 扫描用）。
export const name = 'bicqa-settings-ui'

export function apply() {
  // 无宿主逻辑；浏览器卡片通过 slots 注册。
}
