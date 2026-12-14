export const dashboardPathForRole = (role) =>
  role === 'provider' ? '/provider' : '/customer';

export const customerDashboardPathForSection = (section = 'bookings') => {
  return ['overview', 'services', 'bookings', 'saved', 'messages', 'profile', 'invoices', 'payments', 'notifications', 'support'].includes(section)
    ? `/customer?section=${section}`
    : '/customer?section=bookings';
};

export const dashboardPathAfterLogin = (role, requestedLocation) => {
  const rolePath = dashboardPathForRole(role);
  const requestedPath = requestedLocation?.pathname || '';
  const authorizedPrefix = role === 'provider' ? '/provider' : '/customer';
  if (requestedPath !== authorizedPrefix && !requestedPath.startsWith(`${authorizedPrefix}/`)) return rolePath;
  return `${requestedPath}${requestedLocation.search || ''}${requestedLocation.hash || ''}`;
};

export const customerDashboardSectionFromSearch = (searchParams) => {
  const params = searchParams instanceof URLSearchParams
    ? searchParams
    : new URLSearchParams(String(searchParams || '').replace(/^\?/, ''));
  return ['overview', 'services', 'bookings', 'saved', 'messages', 'profile', 'invoices', 'payments', 'notifications', 'support'].includes(params.get('section'))
    ? params.get('section')
    : 'bookings';
};
