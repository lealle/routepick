import { useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FiMapPin, FiMenu } from 'react-icons/fi';
import { useAuth } from '../../pages/Login/AuthContext';
import { phoneSize, watchSize } from '../../lib/phoneLayout';
import { HomeMenu, TravelNav } from '../TripHome';

function PhoneBar({ loggedIn }) {
  const [open, setOpen] = useState(false);
  return <div className="rp-phone-bar">
    <Link to="/"><FiMapPin />RoutePick</Link>
    <button type="button" aria-label="전체 메뉴" aria-haspopup="dialog"
      onClick={event => { event.currentTarget.focus(); setOpen(true); }}><FiMenu /></button>
    {open && <HomeMenu loggedIn={loggedIn} close={() => setOpen(false)} />}
  </div>;
}

export default function TravelFrame({ children }) {
  const { pathname } = useLocation();
  const { isLoggedIn } = useAuth();
  const phone = useSyncExternalStore(watchSize, phoneSize, () => false);
  const page = pathname.split('/')[1].toLowerCase();
  if (!page || page === 'map' || page === 'mapdetail') return children;
  const dock = phone && ['history', 'mytravel', 'ranking'].includes(page);
  return <div className="rp-frame" data-page={page} data-dock={dock || undefined}>
    {phone && <PhoneBar key={pathname} loggedIn={isLoggedIn} />}
    {children}
    {dock && <TravelNav page={page} loggedIn={isLoggedIn} />}
  </div>;
}
