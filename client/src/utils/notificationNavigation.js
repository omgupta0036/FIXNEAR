export function getNotificationDestination({ role, bookingId, type, conversationId }) {
  if (conversationId || type === 'message' || type === 'message_received') {
    const conversation = conversationId ? `&conversation=${encodeURIComponent(conversationId)}` : '';
    return role === 'provider'
      ? `/provider?tab=messages${conversation}`
      : `/customer?section=messages${conversation}`;
  }

  const id = bookingId ? `&booking=${encodeURIComponent(bookingId)}` : '';
  if (role === 'provider') {
    if (type === 'payment_received') return `/provider?tab=earnings${id}`;
    if (type?.startsWith('invoice_')) return `/provider?tab=invoices${id}`;
    const tab = type === 'new_booking_request' ? 'requests'
      : ['booking_completed', 'work_completed', 'price_proposed', 'price_revision_requested', 'price_final_accepted'].includes(type) ? 'completed'
        : ['booking_cancelled'].includes(type) ? 'cancelled' : 'jobs';
    return `/provider?tab=${tab}${id}`;
  }

  if (type === 'payment_received' || type?.startsWith('payment_')) return `/customer?section=payments${id}`;
  if (type?.startsWith('invoice_')) return `/customer?section=invoices${id}`;
  return `/customer?section=bookings${id}`;
}
