export const getHomeRouteForRole = (role) => {
  if (role === 'admin') return '/admin';
  if (role === 'chairman') return '/chairman';
  if (role === 'arts_secretary') return '/arts-secretary';
  if (role === 'sports_secretary') return '/sports-secretary';
  if (role === 'magazine_editor') return '/magazine-editor';
  if (role === 'event_coordinator') return '/events/management';
  if (role === 'staff_coordinator') return '/events/management';
  return '/student/home';
};
