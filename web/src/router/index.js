import { createRouter, createWebHistory } from 'vue-router';
import { getToken } from '../api/client';

const routes = [
  { path: '/login', component: () => import('../views/Login.vue'), meta: { guest: true } },
  { path: '/register', component: () => import('../views/Register.vue'), meta: { guest: true } },
  { path: '/', component: () => import('../views/ConsultList.vue'), meta: { auth: true } },
  { path: '/project/:consultationId', component: () => import('../views/ProjectDetail.vue'), meta: { auth: true } },
  {
    path: '/chat/:consultationId/:sessionId',
    component: () => import('../views/Chat.vue'),
    meta: { auth: true }
  }
];

const router = createRouter({
  history: createWebHistory(),
  routes
});

router.beforeEach((to) => {
  const authed = !!getToken();
  if (to.meta.auth && !authed) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  if (to.meta.guest && authed) {
    return { path: '/' };
  }
  return true;
});

export default router;
