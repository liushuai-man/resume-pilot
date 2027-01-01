import { useEffect, useRef } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { getCurrentUser } from '@/api/auth.api';
import { useUserStore } from '@/store/useUserStore';
import { logout, migrateGuestWorkspace } from '@/api/auth.api';
import { notification } from '@/components/common/Notification';
import { useResumeStore } from '@/store/useResumeStore';
import { useDocumentStore } from '@/store/useDocumentStore';
import AppFrame from '@/components/layout/AppFrame';
import { GUEST_WORKSPACE_ID_KEY, guestWorkspace } from '@/services/guest-workspace';

export default function HomeLayout() {
  const { clearUser, enterGuestMode, isLoggedIn, isGuest, setUser } = useUserStore();
  const navigate = useNavigate();
  const migrationStarted = useRef(false);
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const clearLoginFlag = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('login');
      window.history.replaceState(window.history.state, '', url);
    };
    const loginSucceeded = urlParams.get('login') === 'success';
    if (isGuest && !loginSucceeded) return;
    // 检查登录状态
    const checkAuth = async () => {
      try {
        const res = await getCurrentUser();
        if (res.code === 200 && res.data) {
          setUser(res.data);
          if (loginSucceeded) {
            notification.success(
              `欢迎回来，${res.data.github_login}！`,
              '登录成功'
            );
            clearLoginFlag();
          }
        } else if (res.code === 401 && !isGuest) {
          clearUser();
        }
      } catch (error) {
        console.error('获取用户信息失败:', error);
        if (!isGuest) clearUser();
        if (loginSucceeded) {
          notification.error(
            'GitHub 授权已返回，但登录状态未能保存，请检查 Cookie 配置',
            '登录失败'
          );
          clearLoginFlag();
        }
      }
    };

    checkAuth();
  }, [clearUser, isGuest, setUser]);

  useEffect(() => {
    if (localStorage.getItem(GUEST_WORKSPACE_ID_KEY)) void guestWorkspace.cleanup();
    const releaseMemory = () => guestWorkspace.releaseMemory();
    window.addEventListener('pagehide', releaseMemory);
    return () => window.removeEventListener('pagehide', releaseMemory);
  }, []);

  useEffect(() => {
    if (!isLoggedIn || migrationStarted.current || !localStorage.getItem(GUEST_WORKSPACE_ID_KEY)) return;
    migrationStarted.current = true;
    void (async () => {
      try {
        const payload = await guestWorkspace.createMigrationPayload();
        if (!payload.entities.length) return;
        sessionStorage.setItem('resume-pilot:guest-migration-pending', payload.workspaceId);
        const response = await migrateGuestWorkspace(payload);
        if (response.code !== 200) throw new Error(response.message);
        await guestWorkspace.markSynced(response.data.mappings);
        sessionStorage.removeItem('resume-pilot:guest-migration-pending');
        notification.success(`已将 ${response.data.migrated} 项游客成果同步到账号`, '游客数据已保留');
      } catch (error) {
        console.error('游客数据迁移失败:', error);
        migrationStarted.current = false;
        notification.error('游客成果仍安全保存在本机，稍后进入工作台会自动重试', '同步尚未完成');
      }
    })();
  }, [isLoggedIn]);

  const handleLogin = () => {
    navigate('/auth/login', { state: { from: window.location.pathname + window.location.search } });
  };

  const handleLogout = async () => {
    try {
      const res = await logout();
      if (res.code !== 200) throw new Error(res.message || '退出登录失败');
    } catch (error) {
      console.error('登出失败:', error);
    } finally {
      useResumeStore.getState().reset();
      useDocumentStore.getState().reset();
      localStorage.removeItem('token');
      sessionStorage.removeItem('token');
      enterGuestMode();
      navigate('/resumes', { replace: true });
      notification.success('已退出登录，当前为游客模式');
    }
  };

  return <AppFrame onLogin={handleLogin} onLogout={() => void handleLogout()}><Outlet /></AppFrame>;
}
