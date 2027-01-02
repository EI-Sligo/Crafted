import React, { useState, useEffect, useRef } from 'react';
import {
  Send,
  Loader2,
  MessageSquare,
  ArrowLeft,
  ShoppingBag,
  Briefcase,
  UserPlus,
  Search,
  X,
  ShieldCheck,
  Sparkles,
  MoreVertical,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Conversation, ChatMessage, UserProfile } from '../types';
import { initialsFor } from '../utils/initials';
import { storageService } from '../services/storage';
import { supabaseService } from '../services/supabaseService';
import { appendPage, prependPage, DEFAULT_PAGE_SIZE, MESSAGES_PAGE_SIZE } from '../utils/pagination';
import { LoadMoreButton } from './LoadMoreButton';
import { useTheme } from '../context/ThemeContext';
import { EmptyState, InviteButton } from './EmptyState';
import { useCountryPack } from '../context/CountryContext';
import { credentialById, formatMoney, formatDistance, formatLocation } from '../config/countries';

interface MessagesTabProps {
  currentUser: UserProfile;
  initialConversationId?: string | null;
  onSelectConversation?: (id: string | null) => void;
}

const renderAvatarOrInitials = (avatarUrl?: string | null, name?: string, sizeClass = 'w-9 h-9 text-xs') => {
  if (avatarUrl && avatarUrl.trim()) {
    return (
      <img
        src={avatarUrl}
        alt={name || 'User'}
        className={`${sizeClass} rounded-full object-cover shrink-0 border border-slate-300 dark:border-slate-700`}
      />
    );
  }
  const initials = initialsFor(name || 'Trade User');
  return (
    <div
      className={`${sizeClass} rounded-full bg-gradient-to-br from-amber-500 to-amber-700 text-slate-950 font-black flex items-center justify-center shrink-0 shadow-sm`}
    >
      {initials}
    </div>
  );
};

export const MessagesTab: React.FC<MessagesTabProps> = ({
  currentUser,
  initialConversationId,
  onSelectConversation,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();

  const [conversations, setConversations] = useState<Conversation[]>(storageService.getConversations());
  const [selectedConvId, setSelectedConvId] = useState<string | null>(
    initialConversationId || null
  );
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // New Chat Modal state
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [candidatePeople, setCandidatePeople] = useState<UserProfile[]>([]);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [hasMoreCandidates, setHasMoreCandidates] = useState(false);
  const [isLoadingMoreCandidates, setIsLoadingMoreCandidates] = useState(false);
  const [candidateOffset, setCandidateOffset] = useState(0);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [menuMsgId, setMenuMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [confirmDeleteConv, setConfirmDeleteConv] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const longPressRef = useRef<number | null>(null);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const [messagesOffset, setMessagesOffset] = useState(0);

  const fetchPeopleForChat = async (query = '') => {
    setIsLoadingCandidates(true);
    try {
      const page = await supabaseService.searchProfilesPage(query, { limit: DEFAULT_PAGE_SIZE, offset: 0 });
      setCandidatePeople(page.items.filter((p) => p.id !== currentUser.id));
      setHasMoreCandidates(page.hasMore);
      setCandidateOffset(page.nextOffset);
    } catch {
      setCandidatePeople(
        storageService.getUsers({ limit: DEFAULT_PAGE_SIZE, offset: 0 }).filter((p) => p.id !== currentUser.id)
      );
      setHasMoreCandidates(false);
      setCandidateOffset(0);
    } finally {
      setIsLoadingCandidates(false);
    }
  };

  const loadMoreCandidates = async () => {
    if (isLoadingMoreCandidates || !hasMoreCandidates) return;
    setIsLoadingMoreCandidates(true);
    try {
      const page = await supabaseService.searchProfilesPage(chatSearchQuery, {
        limit: DEFAULT_PAGE_SIZE,
        offset: candidateOffset,
      });
      setCandidatePeople((prev) =>
        appendPage(prev, page.items.filter((p) => p.id !== currentUser.id))
      );
      setHasMoreCandidates(page.hasMore);
      setCandidateOffset(page.nextOffset);
    } catch (e) {
      console.error('Failed to load more people:', e);
    } finally {
      setIsLoadingMoreCandidates(false);
    }
  };

  const loadOlderMessages = async () => {
    if (!selectedConvId || isLoadingOlderMessages || !hasMoreMessages) return;
    setIsLoadingOlderMessages(true);
    try {
      const page = await supabaseService.getMessagesPage(selectedConvId, {
        limit: MESSAGES_PAGE_SIZE,
        offset: messagesOffset,
      });
      setMessages((prev) => prependPage(prev, page.items));
      setHasMoreMessages(page.hasMore);
      setMessagesOffset(page.nextOffset);
    } catch (e) {
      console.error('Failed to load older messages:', e);
    } finally {
      setIsLoadingOlderMessages(false);
    }
  };

  const handleStartChatWithCandidate = (person: UserProfile) => {
    const convId = storageService.startOrOpenConversationWithUser(person);
    refreshConvList();
    setSelectedConvId(convId);
    if (onSelectConversation) {
      onSelectConversation(convId);
    }
    setShowNewChatModal(false);
  };

  useEffect(() => {
    let cancelled = false;
    supabaseService.getConversations(currentUser.id).then((server) => {
      if (cancelled || !server.length) return;
      setConversations((local) => {
        const serverIds = new Set(server.map((c) => c.id));
        return [...server, ...local.filter((c) => !serverIds.has(c.id))];
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [currentUser.id]);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedConvId(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!selectedConvId) return;
    let isMounted = true;
    // Latest page (50) first; older messages load on demand.
    supabaseService
      .getMessagesPage(selectedConvId, { limit: MESSAGES_PAGE_SIZE, offset: 0 })
      .then((page) => {
        if (!isMounted) return;
        setMessages(page.items);
        setHasMoreMessages(page.hasMore);
        setMessagesOffset(page.nextOffset);
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 100);
      })
      .catch(() => {
        if (isMounted) {
          setMessages(storageService.getMessages(selectedConvId, { limit: MESSAGES_PAGE_SIZE, offset: 0 }));
          setHasMoreMessages(false);
          setMessagesOffset(0);
        }
      });
    return () => {
      isMounted = false;
    };
  }, [selectedConvId]);

  const refreshConvList = () => {
    setConversations(storageService.getConversations());
  };

  const selectedConv = conversations.find((c) => c.id === selectedConvId);

  // Identify the other participant in this thread. Group conversations
  // show the group name/members — never a fallback single person.
  const isGroupConv = Boolean(selectedConv?.groupId || selectedConv?.contextType === 'group');
  const otherUserId = selectedConv?.participantIds.find((id) => id !== currentUser.id) || currentUser.id;
  const groupMemberNames = (selectedConv?.participantIds || [])
    .filter((id) => id !== currentUser.id)
    .map((id) => selectedConv?.participantNames[id])
    .filter(Boolean) as string[];
  const otherUserName = isGroupConv
    ? (selectedConv?.contextTag || 'Group chat')
    : (selectedConv?.participantNames[otherUserId] || 'Trade Professional');
  const otherUserAvatar = isGroupConv ? '' : (selectedConv?.participantAvatars?.[otherUserId] || '');
  const otherUserTrade = isGroupConv
    ? (groupMemberNames.length ? groupMemberNames.join(', ') : 'Group chat — add crew members from Profile → Groups')
    : (selectedConv?.participantTrades[otherUserId] || 'Trade Pro');

  const handleSendMessage = (textToSend?: string) => {
    const text = (textToSend || inputText).trim();
    if (!text || !selectedConvId) return;

    setInputText('');
    void supabaseService.sendMessage(selectedConvId, currentUser.id, text).then((sent) => {
      setMessages((prev) => appendPage(prev.filter((m) => m.id !== sent.id), [sent]));
      if (sent.conversationId !== selectedConvId) setSelectedConvId(sent.conversationId);
      refreshConvList();
    }).catch((e: any) => setChatError(e?.message || 'Message could not be sent.'));

    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);

    // Simulated automated replies only in Demo mode
    if (storageService.getAppMode() === 'demo') {
      setTimeout(() => {
        const peerReplies = [
          'Sound Cian! That suits me grand. Give me a ring when you are on the way.',
          'Perfect, all calibrated and ready to inspect. Let me know what time works best.',
          `Grand job. Send on your ${(credentialById(pack, 'site_safety')?.shortLabel ?? '')} number and I will get you inducted on site for Monday.`,
          'Thanks for reaching out! Yes, still available and in top nick.',
        ];
        const randomReply = peerReplies[Math.floor(Math.random() * peerReplies.length)];
        const reply = storageService.sendMessage(selectedConvId, otherUserId, randomReply);
        setMessages((prev) => appendPage(prev, [reply]));
        refreshConvList();
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 50);
      }, 1200);
    }
  };

  const handleEditMessage = async (msg: ChatMessage) => {
    const text = editText.trim();
    if (!text || !selectedConvId) return;
    setMessages((prev) => prev.map((m) => m.id === msg.id ? { ...m, text, editedAt: new Date().toISOString() } : m));
    setEditingMsgId(null); setMenuMsgId(null);
    try { await supabaseService.editMessage(selectedConvId, msg.id, text); }
    catch (e: any) { setChatError(e?.message || 'Edit failed.'); }
  };
  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!selectedConvId) return;
    setMessages((prev) => prev.map((m) => m.id === msg.id ? { ...m, text: 'This message was deleted', deletedAt: new Date().toISOString() } : m));
    setMenuMsgId(null);
    try { await supabaseService.deleteMessage(selectedConvId, msg.id); }
    catch (e: any) { setChatError(e?.message || 'Delete failed.'); }
  };
  const handleDeleteConversation = async () => {
    if (!selectedConvId) return;
    if (!confirmDeleteConv) { setConfirmDeleteConv(true); return; }
    const id = selectedConvId;
    setConfirmDeleteConv(false); setSelectedConvId(null);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (onSelectConversation) onSelectConversation(null);
    try { await supabaseService.deleteConversationForSelf(id); }
    catch (e: any) { setChatError(e?.message || 'Chat could not be deleted.'); }
  };

  return (
    <div className="max-w-4xl mx-auto px-2 sm:px-4 pt-2 pb-24 space-y-4 flex flex-col">
      {/* Top Banner */}
      <div className={`rounded-3xl p-5 sm:p-6 border relative overflow-hidden shadow-xl shrink-0 ${
        isDark ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 border-slate-800' : 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-900 text-white border-slate-800'
      }`}>
        <div className="absolute right-4 top-1/2 -translate-y-1/2 opacity-10 hidden sm:block">
          <MessageSquare className="w-40 h-40 text-amber-500" />
        </div>
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="inline-flex items-center space-x-2 bg-amber-500/20 text-amber-400 border border-amber-500/30 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Direct Trade Messaging</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
            Messages & Inquiries
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Chat securely with employers, tool sellers, and site apprentices {pack.copy.acrossCountry}.
          </p>
        </div>
      </div>

      <div className={`${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'} border rounded-2xl flex-1 flex overflow-hidden shadow-sm min-h-0`}>
        {/* Left Pane: Conversation List */}
        <div
          className={`w-full sm:w-80 border-r ${isDark ? 'border-slate-800' : 'border-slate-200'} flex flex-col ${
            selectedConvId ? 'hidden sm:flex' : 'flex'
          }`}
        >
          <div className={`p-3 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'} flex items-center justify-between`}>
            <h3 className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'} text-sm flex items-center space-x-1.5`}>
              <MessageSquare className="w-4 h-4 text-amber-500" />
              <span>Direct Messages</span>
            </h3>
            <button
              onClick={() => {
                setShowNewChatModal(true);
                fetchPeopleForChat();
              }}
              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-xs flex items-center space-x-1 transition shadow cursor-pointer"
              title="Start a new chat with any tradesperson"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>New Chat</span>
            </button>
          </div>

          <div className={`flex-1 overflow-y-auto divide-y ${isDark ? 'divide-slate-800/60' : 'divide-slate-100'}`}>
            {conversations.length === 0 ? (
              <div className="p-3">
                <EmptyState
                  title="No conversations yet"
                  description="Message a tradesperson about a job, a tool for sale, or a sighting — or invite your crew so they're one tap away."
                  actionLabel="Start a conversation"
                  onAction={() => { setShowNewChatModal(true); fetchPeopleForChat(); }}
                  inviteUser={currentUser}
                  className="!p-5"
                />
              </div>
            ) : (
              conversations.map((conv) => {
                const isGroup = Boolean(conv.groupId || conv.contextType === 'group');
                const partnerId = conv.participantIds.find((id) => id !== currentUser.id) || currentUser.id;
                const partnerName = isGroup ? (conv.contextTag || 'Group chat') : (conv.participantNames[partnerId] || 'User');
                const partnerAvatar = conv.participantAvatars[partnerId];
                const isSelected = conv.id === selectedConvId;

                return (
                  <button
                    key={conv.id}
                    onClick={() => {
                      setSelectedConvId(conv.id);
                      if (onSelectConversation) onSelectConversation(conv.id);
                    }}
                    className={`w-full text-left p-3.5 transition flex items-start space-x-3 cursor-pointer ${
                      isSelected
                        ? isDark ? 'bg-amber-500/10 border-l-2 border-amber-500' : 'bg-amber-50/80 border-l-2 border-amber-500'
                        : isDark ? 'hover:bg-slate-800/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    {renderAvatarOrInitials(partnerAvatar, partnerName, 'w-10 h-10 text-xs')}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'} text-xs truncate`}>{partnerName}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">{conv.lastMessageTime}</span>
                      </div>

                      {conv.contextTag && (
                        <div className="flex items-center space-x-1 text-[10px] text-amber-500 truncate mt-0.5 font-medium">
                          {conv.contextType === 'marketplace' ? (
                            <ShoppingBag className="w-2.5 h-2.5 shrink-0" />
                          ) : (
                            <Briefcase className="w-2.5 h-2.5 shrink-0" />
                          )}
                          <span className="truncate">{conv.contextTag}</span>
                        </div>
                      )}

                      <p className={`text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'} truncate mt-1`}>{conv.lastMessage}</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Active Chat Window */}
        <div
          className={`flex-1 flex flex-col min-w-0 min-h-0 ${isDark ? 'bg-slate-950/40' : 'bg-slate-50/50'} ${
            !selectedConvId ? 'hidden sm:flex items-center justify-center' : 'flex'
          }`}
        >
          {selectedConv ? (
            <>
              {/* Chat Header */}
              <div className={`p-3 border-b ${isDark ? 'border-slate-800 bg-slate-900/90' : 'border-slate-200 bg-white'} flex items-center justify-between shrink-0`}>
                <div className="flex items-center space-x-2.5 min-w-0">
                  <button
                    onClick={() => {
                      setSelectedConvId(null);
                      if (onSelectConversation) onSelectConversation(null);
                    }}
                    className="sm:hidden p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  {renderAvatarOrInitials(otherUserAvatar, otherUserName, 'w-9 h-9 text-xs')}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center space-x-1.5 min-w-0">
                      <span className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'} text-xs sm:text-sm truncate min-w-0`}>{otherUserName}</span>
                      <span className="text-[10px] bg-amber-500/15 text-amber-500 font-bold px-1.5 py-0.5 rounded shrink-0 max-w-[40%] truncate">
                        {isGroupConv ? 'Group' : otherUserTrade}
                      </span>
                    </div>
                    <div className="text-[11px] text-emerald-500 flex items-center space-x-1 font-medium min-w-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                      <span className="truncate">{isGroupConv ? otherUserTrade : 'Online on site'}</span>
                    </div>
                  </div>
                </div>

                {selectedConv.contextTag && (
                  <div className={`hidden md:flex items-center space-x-1 ${isDark ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'} border px-2.5 py-1 rounded-lg text-xs max-w-xs truncate font-medium`}>
                    <ShoppingBag className="w-3 h-3 text-amber-500 shrink-0" />
                    <span className="truncate">{selectedConv.contextTag}</span>
                  </div>
                )}
              </div>

              <div className={`px-3 py-1.5 flex items-center justify-end gap-2 ${isDark ? 'bg-slate-900/60' : 'bg-white'}`}>
                {chatError && <span role="alert" className="text-[11px] font-bold text-red-500 mr-auto">{chatError}</span>}
                <button type="button" onClick={() => void handleDeleteConversation()}
                  className="min-h-[44px] px-3 rounded-xl text-xs font-bold text-red-500 border border-red-500/40 hover:bg-red-500/10 flex items-center gap-1 cursor-pointer">
                  <Trash2 className="w-3.5 h-3.5" />{confirmDeleteConv ? 'Tap again — delete chat for me' : 'Delete chat'}
                </button>
              </div>

              {/* Messages Body */}
              <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-3 min-h-0">
                {selectedConv.contextTag && (
                  <div className={`${isDark ? 'bg-slate-900/80 border-slate-800 text-slate-300' : 'bg-white border-slate-200 text-slate-700'} border rounded-xl p-2.5 text-center text-xs flex items-center justify-center space-x-2`}>
                    <ShoppingBag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate">Inquiry regarding: <strong>{selectedConv.contextTag}</strong></span>
                  </div>
                )}

                <LoadMoreButton hasMore={hasMoreMessages} loading={isLoadingOlderMessages} onClick={loadOlderMessages} label="Load older messages" />
                {messages.map((msg) => {
                  const isMe = msg.senderId === currentUser.id;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col w-full ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        onTouchStart={() => { if (isMe && !msg.deletedAt) longPressRef.current = window.setTimeout(() => setMenuMsgId(msg.id), 500); }}
                        onTouchEnd={() => { if (longPressRef.current) window.clearTimeout(longPressRef.current); }}
                        onContextMenu={(e) => { if (isMe && !msg.deletedAt) { e.preventDefault(); setMenuMsgId(msg.id); } }}
                        className={`max-w-[85%] sm:max-w-[75%] rounded-2xl p-3 text-xs leading-relaxed break-words overflow-hidden ${
                          isMe
                            ? 'bg-amber-500 text-slate-950 font-medium rounded-tr-sm shadow-md'
                            : isDark
                            ? 'bg-slate-800 text-slate-100 rounded-tl-sm border border-slate-700/60'
                            : 'bg-white text-slate-900 rounded-tl-sm border border-slate-200 shadow-sm'
                        }`}
                      >
                        {msg.attachedItemTitle && (
                          <div
                            className={`mb-1.5 pb-1.5 border-b text-[11px] font-bold flex items-center space-x-1 ${
                              isMe ? 'border-slate-950/20 text-slate-900' : isDark ? 'border-slate-700 text-amber-400' : 'border-slate-200 text-amber-600'
                            }`}
                          >
                            <ShoppingBag className="w-3 h-3 shrink-0" />
                            <span className="truncate">{msg.attachedItemTitle}</span>
                          </div>
                        )}
                        {editingMsgId === msg.id ? (
                          <div className="space-y-2 min-w-[200px]">
                            <textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={3} autoFocus
                              className="w-full rounded-lg border border-slate-400/50 bg-white text-slate-900 p-2 text-xs" />
                            <div className="flex gap-2">
                              <button type="button" onClick={() => void handleEditMessage(msg)} className="min-h-[44px] px-3 rounded-lg bg-slate-950 text-white text-xs font-bold cursor-pointer">Save</button>
                              <button type="button" onClick={() => setEditingMsgId(null)} className="min-h-[44px] px-3 rounded-lg border border-slate-400/60 text-xs font-bold cursor-pointer">Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <p className={`break-words whitespace-pre-wrap ${msg.deletedAt ? 'italic opacity-70' : ''}`}>{msg.text}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-1 px-1 relative">
                        <span className="text-[10px] text-slate-400">
                          {msg.createdAt}{msg.editedAt && !msg.deletedAt ? ' · edited' : ''}
                        </span>
                        {isMe && !msg.deletedAt && editingMsgId !== msg.id && (
                          <>
                            <button type="button" aria-label="Message options" onClick={() => setMenuMsgId(menuMsgId === msg.id ? null : msg.id)}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-amber-500 cursor-pointer">
                              <MoreVertical className="w-4 h-4" />
                            </button>
                            {menuMsgId === msg.id && (
                              <div className={`absolute bottom-full ${isMe ? 'right-0' : 'left-0'} z-20 rounded-xl border shadow-xl overflow-hidden ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}>
                                <button type="button" onClick={() => { setEditingMsgId(msg.id); setEditText(msg.text); setMenuMsgId(null); }}
                                  className="flex items-center gap-2 w-full min-h-[44px] px-4 text-xs font-bold hover:bg-amber-500/10 cursor-pointer"><Pencil className="w-3.5 h-3.5" />Edit</button>
                                <button type="button" onClick={() => void handleDeleteMessage(msg)}
                                  className="flex items-center gap-2 w-full min-h-[44px] px-4 text-xs font-bold text-red-500 hover:bg-red-500/10 cursor-pointer"><Trash2 className="w-3.5 h-3.5" />Delete</button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Quick Preset Trade Replies */}
              <div className={`px-3 py-1.5 border-t ${isDark ? 'border-slate-800/60 bg-slate-900/60' : 'border-slate-200 bg-white'} flex items-center space-x-1.5 overflow-x-auto scrollbar-none no-scrollbar shrink-0`}>
                {[
                  'Is this still available?',
                  'Can I inspect it tomorrow?',
                  'What is your bottom price cash?',
                ].map((preset) => (
                  <button
                    key={preset}
                    onClick={() => setInputText(preset)}
                    className={`shrink-0 ${isDark ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'} border min-h-[44px] px-3.5 py-2 rounded-full text-xs transition cursor-pointer`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              {/* Send Input */}
              <div className={`p-2.5 border-t ${isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'} flex items-center space-x-2 shrink-0`}>
                <input
                  type="text"
                  placeholder="Type message regarding gear or site work..."
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSendMessage();
                  }}
                  className={`flex-1 min-w-0 ${isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400' : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'} border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-400`}
                />
                <button
                  onClick={() => handleSendMessage()}
                  disabled={!inputText.trim()}
                  className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 p-2 rounded-xl font-bold transition cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-slate-400 text-xs">
              Select a conversation from the list to begin direct trade messaging.
            </div>
          )}
        </div>
      </div>

      {/* New Conversation Modal */}
      {showNewChatModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className={`border rounded-3xl max-w-md w-full p-5 shadow-2xl relative max-h-[85vh] flex flex-col ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/40">
              <h3 className="text-sm font-bold flex items-center space-x-2">
                <UserPlus className="w-4 h-4 text-amber-500" />
                <span>Start Direct Conversation</span>
              </h3>
              <button
                onClick={() => setShowNewChatModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search Input */}
            <div className="py-3">
              <div className="relative">
                <Search className="w-4 h-4 text-amber-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search tradespeople by trade, name, or town..."
                  value={chatSearchQuery}
                  onChange={(e) => {
                    setChatSearchQuery(e.target.value);
                    fetchPeopleForChat(e.target.value);
                  }}
                  className={`w-full pl-9 pr-8 py-2 rounded-xl border text-xs focus:outline-none focus:border-amber-500 shadow-inner ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400' : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                  autoFocus
                />
                {chatSearchQuery && (
                  <button
                    onClick={() => {
                      setChatSearchQuery('');
                      fetchPeopleForChat('');
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Candidate list */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-700/20 pr-1 space-y-1">
              {isLoadingCandidates ? (
                <div className="p-6 text-center text-xs text-amber-500 font-medium">
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5"/> Searching tradespeople...
                </div>
              ) : candidatePeople.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 space-y-3">
                  <p>{storageService.getAppMode() === 'live'
                    ? 'No other members registered yet. Invite site colleagues to join your live network!'
                    : 'No tradespeople match this search.'}</p>
                  <InviteButton user={currentUser} />
                </div>
              ) : (
                candidatePeople.map((person) => (
                  <button
                    key={person.id}
                    onClick={() => handleStartChatWithCandidate(person)}
                    className={`w-full text-left p-2.5 rounded-xl transition flex items-center justify-between cursor-pointer ${
                      isDark ? 'hover:bg-slate-800/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center space-x-3 min-w-0 flex-1">
                      {renderAvatarOrInitials(person.avatar, person.name, 'w-10 h-10 text-xs')}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center space-x-1.5">
                          <span className={`font-bold text-xs truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                            {person.name}
                          </span>
                          {person.hasSafePass && (
                            <span className="text-[10px] text-emerald-500 font-bold flex items-center shrink-0">
                              <ShieldCheck className="w-3 h-3 mr-0.5" />
                              {(credentialById(pack, 'site_safety')?.shortLabel ?? '')}
                            </span>
                          )}
                        </div>
                        <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'} truncate`}>
                          <span className="text-amber-500 font-medium">{person.trade}</span> • {person.location?.town || 'Ireland'}
                        </div>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-xs ml-2 shrink-0">
                      Chat
                    </span>
                  </button>
                ))
              )}
              <LoadMoreButton hasMore={hasMoreCandidates} loading={isLoadingMoreCandidates} onClick={loadMoreCandidates} label="Load more tradespeople" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};