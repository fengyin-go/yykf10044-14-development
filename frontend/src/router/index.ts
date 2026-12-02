import { createRouter, createWebHistory } from 'vue-router'

import MulchReqView from '@/views/MulchReqView.vue'
import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/mulchreq', name: 'mulchreq', component: MulchReqView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
