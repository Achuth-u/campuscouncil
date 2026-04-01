import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { CircularProgress, Box } from '@mui/material';
import { getHomeRouteForRole } from '../lib/roleRoutes';
import { chairmanAccessRequestsService } from '../lib/supabaseService';

export default function ProtectedRoute({ 
  children, 
  allowedRoles = [],
  allowApprovedWinnerForEventHandling = false
}) {
  const { currentUser, loading } = useAuth();
  const location = useLocation();
  const [extraAccessLoading, setExtraAccessLoading] = useState(false);
  const [hasExtraAccess, setHasExtraAccess] = useState(false);

  const roleAllowed =
    !currentUser || allowedRoles.length === 0 || allowedRoles.includes(currentUser.role);

  useEffect(() => {
    let active = true;
    const checkExtraAccess = async () => {
      if (!allowApprovedWinnerForEventHandling || !currentUser?.id || roleAllowed) {
        setHasExtraAccess(false);
        setExtraAccessLoading(false);
        return;
      }

      setExtraAccessLoading(true);
      try {
        const requests = await chairmanAccessRequestsService.getByWinnerUser(currentUser.id);
        const approved = (requests || []).some((row) => row?.status === 'approved');
        if (active) setHasExtraAccess(approved);
      } catch (err) {
        if (active) setHasExtraAccess(false);
      } finally {
        if (active) setExtraAccessLoading(false);
      }
    };

    checkExtraAccess();
    return () => {
      active = false;
    };
  }, [allowApprovedWinnerForEventHandling, currentUser?.id, roleAllowed]);

  if (loading) {
    return (
      <Box 
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '100vh',
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
        }}
      >
        <CircularProgress size={60} sx={{ color: 'white' }} />
      </Box>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!roleAllowed && extraAccessLoading) {
    return (
      <Box 
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '100vh',
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
        }}
      >
        <CircularProgress size={60} sx={{ color: 'white' }} />
      </Box>
    );
  }

  if (!roleAllowed && !hasExtraAccess) {
    const redirectPath = getHomeRouteForRole(currentUser.role);
    return <Navigate to={redirectPath} replace />;
  }

  return children;
}
