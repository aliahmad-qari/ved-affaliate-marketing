import React from 'react';
import { MessageCircle } from 'lucide-react';
import './floating-controls.css';

const COMMUNITY_URL = 'https://chat.whatsapp.com/GXhqUbZ8akC8An5iUXOkh2';

export const WhatsAppCommunityButton: React.FC = () => (
  <a
    href={COMMUNITY_URL}
    target="_blank"
    rel="noopener noreferrer"
    aria-label="Join Our WhatsApp Community"
    title="Join Our WhatsApp Community"
    className="ved-floating-control ved-whatsapp-community"
  >
    <MessageCircle size={20} strokeWidth={2.4} aria-hidden="true" />
    <span className="ved-floating-tooltip" role="tooltip">Join Our WhatsApp Community</span>
  </a>
);
