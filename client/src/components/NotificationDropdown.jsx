import NotificationList from './NotificationList';

const NotificationDropdown = ({ onNavigate }) => (
  <div role="dialog" aria-label="Notifications" className="w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-2xl shadow-xl">
    <NotificationList compact onNavigate={onNavigate}/>
  </div>
);

export default NotificationDropdown;
