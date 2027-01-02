import React, { useState, useRef, useEffect } from 'react';
import {
  Heart,
  Loader2,
  MessageSquare,
  Trash2,
  X,
  Plus,
  ShieldCheck,
  Send,
  MapPin,
  Sparkles,
  Clock,
  AlertCircle,
  UserCheck,
  Filter,
  SlidersHorizontal,
  Check,
  Search,
  Camera,
  FolderOpen,
  Share2,
  Eye,
  User,
  Users,
  Flame,
  Award,
  Building2,
  UserPlus,
} from 'lucide-react';
import { SortSelect, usePersistentSort } from './SortSelect';
import { sortItems, ts } from '../utils/sorting';
import { Post, PostComment, TradeStatus, TradeType, UserProfile, GeoLocation, GENERATION_APPRENTICESHIP_SECTORS } from '../types';
import { initialsFor } from '../utils/initials';
import { storageService } from '../services/storage';
import { uploadImageFile, uploadVideoFile } from '../services/mediaUpload';
import { appendPage, DEFAULT_PAGE_SIZE } from '../utils/pagination';
import { LoadMoreButton } from './LoadMoreButton';
import { supabaseService } from '../services/supabaseService';
import { calculateHaversineDistanceKm, matchesTradeFilter } from '../utils/calculations';
import { useTheme } from '../context/ThemeContext';
import { EmptyState } from './EmptyState';
import { IRISH_LOCATIONS } from '../data/locations';
import { useCountryPack } from '../context/CountryContext';
import { credentialById, credentialShortLabel, formatMoney, formatDistance, formatLocation, tradeStatusLabel, tradeStatusOptions, tradeStatusShortLabel } from '../config/countries';
import { matchesTradeStatusFilter, tradeStatusOf } from '../utils/tradeStatus';
import { AVAILABILITY_LABELS, migrateLegacyCredentials } from '../utils/cv';
import { PickerSheet, PickerField, SelectedChips, tradePickerGroups, flatPickerGroup } from './PickerSheet';
import { AdCreatorModal } from './AdCreatorModal';

interface FeedTabProps {
  currentUser: UserProfile;
  currentLocation: GeoLocation;
  onOpenUserProfile: (user: UserProfile) => void;
  onOpenConversation?: (conversationId: string) => void;
  onTriggerStripeCheckout?: (item: { title: string; priceEuros: number; type: 'boost' | 'subscription' | 'job'; itemId?: string; productId?: string }) => void;
}

export const FeedTab: React.FC<FeedTabProps> = ({
  currentUser,
  currentLocation,
  onOpenUserProfile,
  onOpenConversation,
  onTriggerStripeCheckout,
}) => {
  const [showAdModal, setShowAdModal] = useState(false);
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const [activeMainTab, setActiveMainTab] = useState<'feed' | 'people'>('feed');

  // People Search Directory state
  const [peopleSearchQuery, setPeopleSearchQuery] = useState('');
  const [peopleSelectedTrade, setPeopleSelectedTrade] = useState('All');
  const [peopleSelectedCounty, setPeopleSelectedCounty] = useState('All');
  const [peopleSelectedRole, setPeopleSelectedRole] = useState<'all' | TradeStatus>('all');
  const [peopleSupplierOnly, setPeopleSupplierOnly] = useState(false);
  const [peopleMinExperience, setPeopleMinExperience] = useState<number>(0);
  const [peopleSelectedCredential, setPeopleSelectedCredential] = useState('All');
  const [peopleSelectedAvailability, setPeopleSelectedAvailability] = useState('All');
  const [peopleList, setPeopleList] = useState<UserProfile[]>([]);
  const [isLoadingPeople, setIsLoadingPeople] = useState(false);
  const [hasMorePeople, setHasMorePeople] = useState(false);
  const [isLoadingMorePeople, setIsLoadingMorePeople] = useState(false);
  const [followingMap, setFollowingMap] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    if (Array.isArray(currentUser.followingUserIds)) {
      currentUser.followingUserIds.forEach((id) => { map[id] = true; });
    }
    return map;
  });

  const fetchPeople = async (query = peopleSearchQuery) => {
    setIsLoadingPeople(true);
    try {
      const page = await supabaseService.searchProfilesPage(query, { limit: DEFAULT_PAGE_SIZE, offset: 0 });
      setPeopleList(page.items);
      setHasMorePeople(page.hasMore);
    } catch (e) {
      console.error('Failed to search people:', e);
      setPeopleList(storageService.getUsers({ limit: DEFAULT_PAGE_SIZE, offset: 0 }));
      setHasMorePeople(false);
    } finally {
      setIsLoadingPeople(false);
    }
  };

  const loadMorePeople = async () => {
    if (isLoadingMorePeople || !hasMorePeople) return;
    setIsLoadingMorePeople(true);
    try {
      const page = await supabaseService.searchProfilesPage(peopleSearchQuery, {
        limit: DEFAULT_PAGE_SIZE,
        offset: peopleList.length,
      });
      setPeopleList((prev) => appendPage(prev, page.items));
      setHasMorePeople(page.hasMore);
    } catch (e) {
      console.error('Failed to load more people:', e);
    } finally {
      setIsLoadingMorePeople(false);
    }
  };

  useEffect(() => {
    fetchPeople();
  }, []);

  const handleToggleFollow = (targetUser: UserProfile) => {
    const isNowFollowing = !followingMap[targetUser.id];
    setFollowingMap((prev) => ({ ...prev, [targetUser.id]: isNowFollowing }));
    if (isNowFollowing) {
      storageService.followUser(targetUser.id);
    } else {
      storageService.unfollowUser(targetUser.id);
    }
  };

  const handleStartMessageWithUser = (targetUser: UserProfile) => {
    const convId = storageService.startOrOpenConversationWithUser(targetUser);
    if (onOpenConversation) {
      onOpenConversation(convId);
    }
  };

  const [peopleSort,setPeopleSort]=usePersistentSort('people');
  const filteredPeopleRaw = peopleList.filter((p) => {
    if (p.id === currentUser.id) return false;
    if (
      peopleSelectedTrade !== 'All' &&
      !matchesTradeFilter(peopleSelectedTrade, p.trade) &&
      !(p.secondaryTrades ?? []).some((t) => matchesTradeFilter(peopleSelectedTrade, t))
    ) return false;
    if (
      peopleSelectedCredential !== 'All' &&
      !migrateLegacyCredentials(p, pack).some((r) => r.credentialId === peopleSelectedCredential)
    ) return false;
    if (peopleSelectedAvailability !== 'All' && (p.availability ?? 'not_specified') !== peopleSelectedAvailability) return false;
    if (peopleSelectedCounty !== 'All' && p.location?.county !== peopleSelectedCounty) return false;
    if (!matchesTradeStatusFilter(p, peopleSelectedRole, peopleMinExperience)) return false;
    if (peopleSupplierOnly && !p.supplierType) return false;
    return true;
  });

  const filteredPeople = sortItems(filteredPeopleRaw, peopleSort, {date:x=>ts((x as any).createdAt),distanceKm:x=>x.location?calculateHaversineDistanceKm({latitude:currentLocation.latitude,longitude:currentLocation.longitude},{latitude:x.location.latitude,longitude:x.location.longitude}):undefined,experience:x=>x.yearsExperience});
  const [posts, setPosts] = useState<Post[]>(storageService.getPosts({ limit: DEFAULT_PAGE_SIZE, offset: 0 }));
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false);
  const [offlineStatus, setOfflineStatus] = useState(storageService.getCachedPostsWithStatus());
  const [selectedTrades, setSelectedTrades] = useState<string[]>(['All']);
  const [feedMode, setFeedMode] = useState<'all' | 'following'>('all');
  const [selectedRadiusKm, setSelectedRadiusKm] = useState<number | 'all'>('all');
  const [feedKeywordSearch, setFeedKeywordSearch] = useState('');
  const [expandedCommentsPostId, setExpandedCommentsPostId] = useState<string | null>(null);
  const [commentInputs, setCommentInputs] = useState<{ [postId: string]: string }>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [picker, setPicker] = useState<null | 'feedTrades' | 'peopleTrade' | 'peopleCounty' | 'peopleCredential' | 'postTrade'>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // New post modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [newTradeTag, setNewTradeTag] = useState<TradeType>(currentUser.trade);
  const [newUserLevel, setNewUserLevel] = useState<string>(tradeStatusLabel(pack, tradeStatusOf(currentUser)));
  const [selectedMediaType, setSelectedMediaType] = useState<'image' | 'video' | 'none'>('none');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [videoDuration, setVideoDuration] = useState<number | undefined>(undefined);
  const [isProcessingMedia, setIsProcessingMedia] = useState(false);
  const [mediaStatusMsg, setMediaStatusMsg] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [touchStartY, setTouchStartY] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);

  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editPostText, setEditPostText] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editCommentText, setEditCommentText] = useState('');

  const handleStartEditPost = (post: Post) => {
    setEditingPostId(post.id);
    setEditPostText(post.content);
  };

  const handleSaveEditPost = async (postId: string) => {
    if (!editPostText.trim()) return;
    try {
      await supabaseService.editPost(postId, editPostText.trim());
      setEditingPostId(null);
      refreshPosts();
    } catch (err: any) {
      console.error('Failed to edit post:', err);
      alert(`Could not save changes: ${err.message || 'Please check connection'}`);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    await supabaseService.deleteComment(commentId);
    refreshPosts();
  };

  const handleStartEditComment = (comment: PostComment) => {
    setEditingCommentId(comment.id);
    setEditCommentText(comment.text);
  };

  const handleSaveEditComment = async (commentId: string) => {
    if (!editCommentText.trim()) return;
    await supabaseService.editComment(commentId, editCommentText.trim());
    setEditingCommentId(null);
    refreshPosts();
  };

  const refreshPosts = () => {
    storageService.updateSyncTimestamp();
    const status = storageService.getCachedPostsWithStatus();
    // Cache holds the first page only; Load more re-fetches from there.
    const firstPage = status.posts.slice(0, DEFAULT_PAGE_SIZE);
    setPosts(firstPage);
    setHasMorePosts(firstPage.length >= DEFAULT_PAGE_SIZE);
    setOfflineStatus(status);
  };

  const loadMorePosts = async () => {
    if (isLoadingMorePosts || !hasMorePosts) return;
    setIsLoadingMorePosts(true);
    try {
      const page = await supabaseService.getPostsPage({ limit: DEFAULT_PAGE_SIZE, offset: posts.length });
      setPosts((prev) => appendPage(prev, page.items));
      setHasMorePosts(page.hasMore);
    } catch (e) {
      console.error('Failed to load more posts:', e);
    } finally {
      setIsLoadingMorePosts(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    supabaseService
      .getPostsPage({ limit: DEFAULT_PAGE_SIZE, offset: 0 })
      .then((page) => {
        if (isMounted && page) {
          setPosts(page.items);
          setHasMorePosts(page.hasMore);
          setOfflineStatus(storageService.getCachedPostsWithStatus());
        }
      })
      .catch((err) => {
        console.warn('Initial post fetch from Supabase:', err);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const handlePullToRefresh = async () => {
    setIsRefreshing(true);
    try {
      await storageService.syncWithSupabase();
      refreshPosts();
    } catch (e) {
      console.error(e);
      refreshPosts();
    } finally {
      setIsRefreshing(false);
      setPullDistance(0);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY === 0) {
      setTouchStartY(e.touches[0].clientY);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartY > 0 && window.scrollY === 0) {
      const currentY = e.touches[0].clientY;
      const distance = currentY - touchStartY;
      if (distance > 0 && distance < 150) {
        setPullDistance(distance);
      }
    }
  };

  const handleTouchEnd = () => {
    if (pullDistance > 60 && !isRefreshing) {
      handlePullToRefresh();
    } else {
      setPullDistance(0);
    }
    setTouchStartY(0);
  };


  const [feedSort,setFeedSort]=usePersistentSort('feed');
  const filteredPostsRaw = posts.filter((post) => {
    if (feedMode === 'following') {
      const isMe = post.userId === currentUser.id;
      const isFollowed = currentUser.followingUserIds.includes(post.userId);
      if (!isMe && !isFollowed) return false;
    }

    if (!selectedTrades.includes('All') && selectedTrades.length > 0) {
      const postTrade = post.tradeTag || post.userTrade;
      const matchesAny = selectedTrades.some((t) => matchesTradeFilter(t, postTrade));
      if (!matchesAny) return false;
    }

    if (selectedRadiusKm !== 'all') {
      const distance = calculateHaversineDistanceKm(
        { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
        { latitude: post.location.latitude, longitude: post.location.longitude }
      );
      if (distance > selectedRadiusKm) return false;
    }

    if (feedKeywordSearch.trim()) {
      const q = feedKeywordSearch.toLowerCase();
      const matchContent = post.content.toLowerCase().includes(q);
      const matchAuthor = post.userName.toLowerCase().includes(q);
      const matchTrade = (post.tradeTag || '').toLowerCase().includes(q);
      if (!matchContent && !matchAuthor && !matchTrade) return false;
    }

    return true;
  });

  const filteredPosts = sortItems(filteredPostsRaw, feedSort, {date:x=>ts(x.createdAt),distanceKm:x=>calculateHaversineDistanceKm({latitude:currentLocation.latitude,longitude:currentLocation.longitude},{latitude:x.location.latitude,longitude:x.location.longitude}),likes:x=>x.likesCount??x.likes});
  const handleLike = async (postId: string) => {
    const before = posts.find((p) => p.id === postId);
    if (!before) return;
    const optimisticLiked = !before.likedByCurrentUser;
    const optimisticCount = Math.max(0, (before.likesCount || 0) + (optimisticLiked ? 1 : -1));
    setPosts((prev) => prev.map((p) => p.id === postId
      ? { ...p, likedByCurrentUser: optimisticLiked, isLiked: optimisticLiked, likes: optimisticCount, likesCount: optimisticCount } : p));
    try {
      const truth = await supabaseService.toggleLikePost(postId);
      setPosts((prev) => prev.map((p) => p.id === postId
        ? { ...p, likedByCurrentUser: truth.liked, isLiked: truth.liked, likes: truth.likesCount, likesCount: truth.likesCount } : p));
    } catch (err) {
      console.error('Like failed, rolling back:', err);
      setPosts((prev) => prev.map((p) => p.id === postId ? before : p));
    }
  };

  const handleDeletePost = async (postId: string) => {
    await supabaseService.deletePost(postId);
    refreshPosts();
  };

  const handleAddComment = async (postId: string) => {
    const text = commentInputs[postId]?.trim();
    if (!text) return;
    await supabaseService.addComment(postId, text);
    setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
    refreshPosts();
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsProcessingMedia(true);
    setMediaError(null);
    setMediaStatusMsg(null);
    try {
      const file = files[0];
      const isVideo = file.type.startsWith('video');

      if (isVideo) {
        setMediaStatusMsg('Uploading video\u2026');
        const result = await uploadVideoFile(file);
        setSelectedMediaType('video');
        setMediaUrls([result.url]);
        setVideoDuration(result.durationSeconds);
        setMediaStatusMsg(`Video uploaded: ${result.durationSeconds?.toFixed(1)}s`);
      } else {
        setMediaStatusMsg('Uploading photo\u2026');
        const result = await uploadImageFile(file);
        setSelectedMediaType('image');
        setMediaUrls([result.url]);
        setVideoDuration(undefined);
        setMediaStatusMsg('Photo uploaded and ready to post.');
      }
    } catch (err: any) {
      console.error(err);
      setMediaStatusMsg(null);
      setMediaError(err?.message || 'Failed to upload media file. Please try again.');
    } finally {
      setIsProcessingMedia(false);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;

    setIsProcessingMedia(true);
    setMediaError(null);
    setMediaStatusMsg('Publishing post to Crafted network...');

    try {
      await supabaseService.createPost({
        userId: currentUser.id,
        userName: currentUser.name,
        userHandle: currentUser.handle,
        userAvatar: currentUser.avatar,
        userTrade: currentUser.trade,
        userHasSafePass: currentUser.hasSafePass,
        userApprenticePhase: currentUser.apprenticePhase,
        hasSafePass: currentUser.hasSafePass,
        userPhase: currentUser.apprenticePhase,
        content: newContent.trim(),
        mediaType: selectedMediaType,
        mediaUrls: mediaUrls.length > 0 ? mediaUrls : [],
        videoDurationSeconds: videoDuration,
        location: currentLocation,
        tradeTag: newTradeTag,
        userLevel: newUserLevel,
      });

      setNewContent('');
      setSelectedMediaType('none');
      setMediaUrls([]);
      setVideoDuration(undefined);
      setMediaStatusMsg(null);
      setMediaError(null);
      setShowCreateModal(false);
      refreshPosts();
    } catch (err: any) {
      console.error('Failed to create post:', err);
      setMediaError(`Could not publish post: ${err.message || 'Please verify database connection.'}`);
    } finally {
      setIsProcessingMedia(false);
    }
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="pb-16 max-w-2xl mx-auto px-3 sm:px-4 py-4 space-y-3 relative"
    >
      {/* Segmented Top Switcher: Feed vs Search Tradespeople */}
      <div className={`p-1 rounded-2xl flex items-center border shadow-sm ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
        <button
          onClick={() => setActiveMainTab('feed')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 transition cursor-pointer ${
            activeMainTab === 'feed'
              ? 'bg-amber-500 text-slate-950 shadow font-black'
              : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Flame className="w-4 h-4" />
          <span>Site Feed</span>
        </button>
        <button
          onClick={() => {
            setActiveMainTab('people');
            if (peopleList.length === 0) {
              fetchPeople();
            }
          }}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 transition cursor-pointer ${
            activeMainTab === 'people'
              ? 'bg-amber-500 text-slate-950 shadow font-black'
              : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Find Tradespeople</span>
        </button>
      </div>

      {activeMainTab === 'feed' ? (
        <>
          {(pullDistance > 10 || isRefreshing) && (
            <div className="flex items-center justify-center py-2 text-xs text-amber-500 font-bold transition-all">
              <Loader2 className="w-4 h-4 animate-spin mr-1.5"/>
              <span>{isRefreshing ? 'Syncing latest site posts from database...' : pullDistance > 60 ? 'Release to refresh feed' : 'Pull down to refresh'}</span>
            </div>
          )}
      {/* Top Banner */}
      <div className={`rounded-2xl p-3 sm:p-5 border relative overflow-hidden shadow-sm ${
        isDark ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 border-slate-800' : 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-900 text-white border-slate-800'
      }`}>
        <div className="absolute right-4 top-1/2 -translate-y-1/2 opacity-10 hidden sm:block">
          <Flame className="w-48 h-48 text-amber-500" />
        </div>
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="hidden sm:inline-flex items-center space-x-2 bg-amber-500/20 text-amber-400 border border-amber-500/30 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{pack.copy.community}</span>
          </div>
          <h1 className="text-lg sm:text-2xl font-black tracking-tight text-white">
            Site Feed
          </h1>
          <p className="hidden sm:block text-sm text-slate-300 leading-relaxed">
            Real-time updates, photos, and site notes from tradespeople {pack.copy.acrossCountry}.
          </p>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setShowCreateModal(true)}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs transition cursor-pointer flex items-center justify-center space-x-1.5 shadow-lg min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>Create Post</span>
            </button>
            <button
              onClick={() => setShowAdModal(true)}
              className="bg-white/10 hover:bg-white/20 text-amber-300 border border-amber-500/40 font-black px-4 py-2.5 rounded-xl text-xs transition cursor-pointer flex items-center justify-center space-x-1.5 min-h-[44px]"
            >
              <Sparkles className="w-4 h-4" />
              <span>Advertise</span>
            </button>
          </div>
          <AdCreatorModal
            isOpen={showAdModal}
            onClose={() => setShowAdModal(false)}
            currentUser={currentUser}
            onTriggerStripeCheckout={onTriggerStripeCheckout || (() => undefined)}
          />
        </div>
      </div>

      {/* ULTRA-COMPACT STREAMLINED FEED CONTROL CENTER */}
      <div
        className={`rounded-2xl p-2.5 shadow-sm space-y-2 border transition-colors w-full min-w-0 relative ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center space-x-2 relative">
          <div
            className={`transition-all duration-300 ${
              isSearchFocused
                ? 'absolute inset-x-0 -top-0.5 z-40 flex items-center bg-slate-900 dark:bg-slate-900 rounded-xl'
                : 'flex-1 min-w-0 relative'
            }`}
          >
            <Search className="w-3.5 h-3.5 text-amber-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search feed posts by keyword, trade, or author..."
              value={feedKeywordSearch}
              onChange={(e) => setFeedKeywordSearch(e.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => {
                setTimeout(() => setIsSearchFocused(false), 200);
              }}
              className={`w-full min-h-[44px] pl-9 pr-8 py-2 rounded-xl border text-xs focus:outline-none focus:border-amber-500 shadow-md ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
            {isSearchFocused && feedKeywordSearch && (
              <button
                type="button"
                onClick={() => setFeedKeywordSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 rounded-full cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            className={`flex items-center space-x-1 shrink-0 transition-all duration-300 ${
              isSearchFocused ? 'opacity-0 pointer-events-none w-0 overflow-hidden' : 'opacity-100'
            }`}
          >
            <button
              onClick={() => setFeedMode(feedMode === 'all' ? 'following' : 'all')}
              className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer whitespace-nowrap flex items-center ${
                feedMode === 'following'
                  ? 'c-chip-active'
                  : isDark ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
              title="Toggle All vs Following"
            >
              {feedMode === 'following' ? `Following (${currentUser.followingUserIds.length})` : 'All Activity'}
            </button>

            <button
              onClick={() => setPicker('feedTrades')}
              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition flex items-center space-x-1 cursor-pointer ${
                !selectedTrades.includes('All')
                  ? 'c-chip-active'
                  : isDark ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
              title="Filter Trades"
            >
              <Filter className="w-3 h-3 text-amber-500" />
              <span>{selectedTrades.includes('All') ? 'Trades' : selectedTrades.length}</span>
            </button>

            <button
              onClick={() => setShowCreateModal(true)}
              className="min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-2.5 py-2 rounded-xl text-xs flex items-center space-x-1 cursor-pointer shadow-sm whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Post</span>
            </button>
          </div>
        </div>

        {!selectedTrades.includes('All') && (
          <div className={`flex items-start justify-between gap-2 pt-2 border-t ${isDark ? 'border-slate-800/80' : 'border-slate-100'} text-xs`}>
            <SelectedChips
              values={selectedTrades}
              onRemove={(t) => {
                const next = selectedTrades.filter((x) => x !== t);
                setSelectedTrades(next.length ? next : ['All']);
              }}
            />
            <button
              onClick={() => setSelectedTrades(['All'])}
              className="min-h-[44px] text-slate-400 hover:text-amber-500 font-semibold cursor-pointer flex items-center space-x-1 shrink-0 px-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>

      <PickerSheet
        open={picker === 'feedTrades'}
        onClose={() => setPicker(null)}
        title="Filter by trade"
        subtitle="Pick one or more trades. Nothing selected shows everything."
        groups={tradePickerGroups()}
        selected={selectedTrades.filter((t) => t !== 'All')}
        multi
        searchPlaceholder="Search trades…"
        clearLabel="Show all"
        onApply={(values) => setSelectedTrades(values.length ? values : ['All'])}
      />

      {/* Post List */}
      <div className="space-y-4">
        <div className="c-toolbar justify-between px-0.5">
          <span className="c-result-count">{filteredPosts.length} update{filteredPosts.length === 1 ? '' : 's'}</span>
          <SortSelect value={feedSort} onChange={setFeedSort} isDark={isDark} options={['newest','nearest','most_liked']} />
        </div>
        {filteredPosts.length === 0 ? (
          <EmptyState
            title={posts.length === 0 ? 'No site updates yet' : 'Nothing matches those filters'}
            description={posts.length === 0
              ? `Crafted is just getting going around ${currentLocation.town}. Post the first site update, or invite your crew so the feed fills with people you know.`
              : feedMode === 'following'
                ? 'No posts from tradespeople you follow in this trade or radius. Widen the filters or find people near you.'
                : 'No site updates found for the selected trades and radius.'}
            actionLabel="Post the first update"
            onAction={() => setShowCreateModal(true)}
            secondaryLabel="Reset filters"
            onSecondary={() => { setSelectedTrades(['All']); setFeedMode('all'); setSelectedRadiusKm('all'); setFeedKeywordSearch(''); }}
            inviteUser={currentUser}
          />
        ) : (
          filteredPosts.map((post) => {
            const distanceKm = calculateHaversineDistanceKm(
              { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
              { latitude: post.location.latitude, longitude: post.location.longitude }
            );
            const isAuthor = post.userId === currentUser.id;
            const comments = storageService.getCommentsForPost(post.id);
            const isCommentsOpen = expandedCommentsPostId === post.id;
            const isFollowingAuthor = currentUser.followingUserIds.includes(post.userId);

            const authorProfile = storageService.getUserById(post.userId) || {
              id: post.userId,
              name: post.userName,
              handle: post.userHandle,
              trade: post.userTrade,
              hasSafePass: post.hasSafePass,
              apprenticePhase: post.userPhase,
              avatar: post.userAvatar,
              location: post.location,
              yearsExperience: 5,
              bio: '',
              phone: '',
              email: '',
              hasCifBadge: false,
              followingUserIds: [],
              followersCount: 10,
              portfolio: [],
              workHistory: [],
            };

            return (
              <article
                key={post.id}
                className={`rounded-2xl border shadow-sm transition space-y-3.5 p-4 sm:p-5 ${
                  isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-3">
                    <button
                      onClick={() => onOpenUserProfile(authorProfile as UserProfile)}
                      className="cursor-pointer group relative"
                      title="View user profile & credentials"
                    >
                      {post.userAvatar ? (
                        <img
                          src={post.userAvatar}
                          alt={post.userName}
                          className="w-11 h-11 rounded-full object-cover border-2 border-amber-500/60 group-hover:border-amber-400 transition"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-slate-800 text-amber-500 border-2 border-amber-500/60 flex items-center justify-center font-bold text-xs select-none">
                          {post.userName ? initialsFor(post.userName) : <User className="w-5 h-5" />}
                        </div>
                      )}
                    </button>
                    <div>
                      <div className="flex items-center space-x-1.5 flex-wrap">
                        <button
                          onClick={() => onOpenUserProfile(authorProfile as UserProfile)}
                          className={`font-black text-sm text-left hover:text-amber-500 transition cursor-pointer ${
                            isDark ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {post.userName}
                        </button>
                        {isFollowingAuthor && !isAuthor && (
                          <span className="text-[10px] bg-amber-500/15 text-amber-500 border border-amber-500/30 px-1.5 py-0.2 rounded font-bold">
                            Following
                          </span>
                        )}
                        {post.hasSafePass && (
                          <span
                            className="inline-flex items-center space-x-0.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-bold px-1.5 py-0.2 rounded"
                            title={`${(credentialById(pack, 'site_safety')?.shortLabel ?? '')} listed by author`}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>{(credentialById(pack, 'site_safety')?.shortLabel ?? '')}</span>
                          </span>
                        )}
                        {post.userPhase && (
                          <span className="text-[10px] bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30 font-bold px-1.5 py-0.2 rounded">
                            Phase {post.userPhase}
                          </span>
                        )}
                        {post.userLevel && (
                          <span className="text-[10px] bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 font-bold px-1.5 py-0.2 rounded">
                            {post.userLevel}
                          </span>
                        )}
                      </div>
                      <div className={`flex items-center space-x-2 text-[11px] mt-0.5 flex-wrap ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        <span className="text-amber-500 font-semibold">{post.userTrade}</span>
                        <span>•</span>
                        <span>{post.createdAt}</span>
                        <span>•</span>
                        <span className="flex items-center space-x-1">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          <span>
                            {post.location.town} ({formatDistance(pack, distanceKm)} away)
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {isAuthor && (
                    <div className="flex items-center space-x-1">
                      <button
                        onClick={() => handleStartEditPost(post)}
                        className={`px-2 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                          isDark ? 'text-slate-400 hover:text-amber-400 hover:bg-slate-800' : 'text-slate-600 hover:text-amber-600 hover:bg-slate-100'
                        }`}
                        title="Edit post"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDeletePost(post.id)}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${
                          isDark ? 'text-slate-500 hover:text-red-400 hover:bg-slate-800' : 'text-slate-400 hover:text-red-500 hover:bg-slate-100'
                        }`}
                        title="Delete post"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {editingPostId === post.id ? (
                  <div className="space-y-2 pt-1">
                    <textarea
                      value={editPostText}
                      onChange={(e) => setEditPostText(e.target.value)}
                      rows={3}
                      className={`w-full p-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
                        isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                      }`}
                    />
                    <div className="flex items-center justify-end space-x-2">
                      <button
                        onClick={() => setEditingPostId(null)}
                        className="px-3 py-1 rounded-lg text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleSaveEditPost(post.id)}
                        className="px-3 py-1 rounded-lg text-xs font-bold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                      >
                        Save Changes
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                    {post.content}
                  </p>
                )}

                {post.mediaUrls && post.mediaUrls.length > 0 && (
                  <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
                    {post.mediaType === 'video' ? (
                      <div className="relative">
                        <video
                          src={post.mediaUrls[0]}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-h-96 object-contain mx-auto"
                        />
                        {post.videoDurationSeconds && (
                          <span className="absolute bottom-3 right-3 bg-black/80 backdrop-blur-md text-amber-400 font-mono text-[10px] px-2 py-0.5 rounded border border-amber-500/40 flex items-center space-x-1 pointer-events-none">
                            <Clock className="w-3 h-3" />
                            <span>{post.videoDurationSeconds.toFixed(1)}s (Max 30s)</span>
                          </span>
                        )}
                      </div>
                    ) : (
                      <img
                        src={post.mediaUrls[0]}
                        alt="Work capture"
                        className="w-full max-h-96 object-cover hover:scale-[1.01] transition duration-200"
                        loading="lazy"
                      />
                    )}
                  </div>
                )}

                <div
                  className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-2 border-t text-xs min-w-0 ${
                    isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:gap-4 min-w-0">
                    <button
                      onClick={() => handleLike(post.id)}
                      className={`flex items-center space-x-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                        post.likedByCurrentUser
                          ? 'text-red-500 font-bold'
                          : isDark
                          ? 'hover:text-red-400'
                          : 'hover:text-red-500'
                      }`}
                    >
                      <Heart
                        className={`w-4 h-4 ${post.likedByCurrentUser ? 'fill-red-500' : ''}`}
                      />
                      <span>{post.likesCount}</span>
                    </button>

                    <button
                      onClick={() =>
                        setExpandedCommentsPostId(isCommentsOpen ? null : post.id)
                      }
                      className={`flex items-center space-x-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                        isDark ? 'hover:text-white' : 'hover:text-slate-900'
                      }`}
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>{comments.length}</span>
                    </button>

                    <div className="flex items-center space-x-1 opacity-80 whitespace-nowrap shrink-0" title="Post Views Tracker">
                      <Eye className="w-4 h-4 shrink-0" />
                      <span className="whitespace-nowrap">{post.viewsCount || 142} views</span>
                    </div>

                    <button
                      onClick={async () => {
                        const shareData = {
                          title: `Crafted TradeNet Ireland - Post by ${post.userName}`,
                          text: post.content,
                          url: window.location.href,
                        };
                        try {
                          if (navigator.share) {
                            await navigator.share(shareData);
                          } else {
                            await navigator.clipboard.writeText(`${post.content}\n\nShared via Crafted TradeNet Ireland`);
                            alert('Post content copied to clipboard successfully!');
                          }
                        } catch (err) {
                          console.log('Share canceled or failed', err);
                        }
                      }}
                      className={`flex items-center space-x-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                        isDark ? 'hover:text-amber-400' : 'hover:text-amber-600'
                      }`}
                      title="Share Post"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>Share</span>
                    </button>
                  </div>

                  {post.tradeTag && (
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full truncate min-w-0 ${
                      isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
                    }`}>
                      #{post.tradeTag.replace(/\s+/g, '')}
                    </span>
                  )}
                </div>

                {isCommentsOpen && (
                  <div
                    className={`pt-3 border-t space-y-3 ${
                      isDark ? 'border-slate-800' : 'border-slate-200'
                    }`}
                  >
                    {comments.length > 0 && (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {comments.map((comment) => {
                          const isCommentAuthor = comment.userId === currentUser.id;
                          return (
                            <div
                              key={comment.id}
                              className={`p-2.5 rounded-xl border text-xs space-y-1 ${
                                isDark ? 'bg-slate-800/60 border-slate-700/60' : 'bg-slate-50 border-slate-200'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                                  {comment.userName}
                                </span>
                                <div className="flex items-center space-x-2">
                                  <span className={`text-[10px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                                    {comment.createdAt}
                                  </span>
                                  {isCommentAuthor && (
                                    <div className="flex items-center space-x-1">
                                      <button
                                        onClick={() => handleStartEditComment(comment)}
                                        className="text-amber-500 font-semibold hover:underline cursor-pointer"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        onClick={() => handleDeleteComment(comment.id)}
                                        className="text-red-400 hover:text-red-500 font-semibold cursor-pointer"
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {editingCommentId === comment.id ? (
                                <div className="space-y-2 pt-1">
                                  <input
                                    type="text"
                                    value={editCommentText}
                                    onChange={(e) => setEditCommentText(e.target.value)}
                                    className={`w-full p-2 rounded-lg border text-xs ${
                                      isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                                    }`}
                                  />
                                  <div className="flex justify-end space-x-2">
                                    <button
                                      onClick={() => setEditingCommentId(null)}
                                      className="text-slate-400 hover:text-white text-[11px]"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      onClick={() => handleSaveEditComment(comment.id)}
                                      className="text-amber-500 font-bold text-[11px]"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <p className={isDark ? 'text-slate-300' : 'text-slate-700'}>{comment.text}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center space-x-2">
                      <input
                        type="text"
                        placeholder="Add on-site advice or comment..."
                        value={commentInputs[post.id] || ''}
                        onChange={(e) =>
                          setCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddComment(post.id);
                        }}
                        className={`flex-1 border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                          isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                        }`}
                      />
                      <button
                        onClick={() => handleAddComment(post.id)}
                        disabled={!commentInputs[post.id]?.trim()}
                        className="bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold p-2 rounded-xl transition cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
          <LoadMoreButton hasMore={hasMorePosts} loading={isLoadingMorePosts} onClick={loadMorePosts} label="Load more posts" />
        </>
      ) : (
        /* FIND TRADESPEOPLE DIRECTORY */
        <div className="space-y-3 animate-fadeIn">
          {/* Search Bar & Filters Card */}
          <div
            className={`rounded-2xl p-3 shadow-sm border space-y-3 ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center space-x-2">
              <div className="flex-1 relative">
                <Search className="w-4 h-4 text-amber-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by trade, skill, ticket, name, or town..."
                  value={peopleSearchQuery}
                  onChange={(e) => setPeopleSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      fetchPeople(peopleSearchQuery);
                    }
                  }}
                  className={`w-full pl-9 pr-8 py-2 rounded-xl border text-xs focus:outline-none focus:border-amber-500 shadow-inner ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400' : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-500'
                  }`}
                />
                {peopleSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setPeopleSearchQuery('');
                      fetchPeople('');
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 rounded-full cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                onClick={() => fetchPeople(peopleSearchQuery)}
                disabled={isLoadingPeople}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0 flex items-center space-x-1 transition cursor-pointer disabled:opacity-50"
              >
                {isLoadingPeople ? (
                  <Loader2 className="w-4 h-4 animate-spin"/>
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Search</span>
                  </>
                )}
              </button>
            </div>

            {/* Filter Dropdowns: Trade & County */}
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-700/30">
              <div>
                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Trade Discipline
                </label>
                <PickerField
                  ariaLabel="Trade discipline"
                  valueLabel={peopleSelectedTrade === 'All' ? 'All trades' : peopleSelectedTrade}
                  onClick={() => setPicker('peopleTrade')}
                />
              </div>

              <div>
                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Irish County
                </label>
                <PickerField
                  ariaLabel="County"
                  valueLabel={peopleSelectedCounty === 'All' ? pack.allRegionsLabel : peopleSelectedCounty}
                  onClick={() => setPicker('peopleCounty')}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Qualification / Ticket
                </label>
                <PickerField
                  ariaLabel="Qualification or ticket"
                  valueLabel={peopleSelectedCredential === 'All' ? 'Any ticket' : (credentialById(pack, peopleSelectedCredential)?.label ?? peopleSelectedCredential)}
                  onClick={() => setPicker('peopleCredential')}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Availability
                </label>
                <select
                  value={peopleSelectedAvailability}
                  onChange={(e) => setPeopleSelectedAvailability(e.target.value)}
                  className={`w-full text-xs py-1.5 px-2.5 rounded-xl border focus:outline-none focus:border-amber-500 cursor-pointer ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                >
                  <option value="All">Any availability</option>
                  <option value="looking_for_work">{AVAILABILITY_LABELS.looking_for_work}</option>
                  <option value="available_for_nixers">{AVAILABILITY_LABELS.available_for_nixers}</option>
                  <option value="not_available">{AVAILABILITY_LABELS.not_available}</option>
                </select>
              </div>
            </div>

            {/* Status + experience filters (optional; default shows everyone) */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>Trade status</label>
                <select value={peopleSelectedRole} onChange={(e) => setPeopleSelectedRole(e.target.value as 'all' | TradeStatus)} className={`min-h-[44px] w-full text-xs py-2 px-2.5 rounded-xl border focus:outline-none focus:border-amber-500 cursor-pointer ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'}`}>
                  <option value="all">All statuses</option><option value="employer_business">Businesses</option>
                  {tradeStatusOptions(pack).map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}
                </select>
              </div>
              <div>
                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>Experience</label>
                <select value={peopleMinExperience} onChange={(e) => setPeopleMinExperience(Number(e.target.value))} className={`min-h-[44px] w-full text-xs py-2 px-2.5 rounded-xl border focus:outline-none focus:border-amber-500 cursor-pointer ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'}`}>
                  <option value={0}>Any experience</option>
                  <option value={2}>2+ years</option>
                  <option value={5}>5+ years</option>
                  <option value={10}>10+ years</option>
                  <option value={20}>20+ years</option>
                </select>
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-black min-h-[44px] cursor-pointer"><input type="checkbox" checked={peopleSupplierOnly} onChange={(e)=>setPeopleSupplierOnly(e.target.checked)} className="w-5 h-5" /> Suppliers / manufacturers / wholesalers only</label>
          <PickerSheet
            open={picker === 'peopleTrade'}
            onClose={() => setPicker(null)}
            title="Trade discipline"
            groups={[{ options: [{ value: 'All', label: 'All trades & disciplines' }] }, ...tradePickerGroups()]}
            selected={[peopleSelectedTrade]}
            searchPlaceholder="Search trades…"
            onApply={(v) => setPeopleSelectedTrade(v[0] ?? 'All')}
          />
          <PickerSheet
            open={picker === 'peopleCounty'}
            onClose={() => setPicker(null)}
            title={pack.regionLabel}
            groups={[{ options: [{ value: 'All', label: pack.allRegionsLabel }] }, ...flatPickerGroup([...new Set(pack.locations.map((l) => l.county))].sort())]}
            selected={[peopleSelectedCounty]}
            searchPlaceholder={`Search ${pack.regionLabel.toLowerCase()}s…`}
            onApply={(v) => setPeopleSelectedCounty(v[0] ?? 'All')}
          />
          <PickerSheet
            open={picker === 'peopleCredential'}
            onClose={() => setPicker(null)}
            title="Qualification / ticket"
            groups={[{ options: [{ value: 'All', label: 'Any ticket' }, ...pack.credentials.map((c) => ({ value: c.id, label: c.label }))] }]}
            selected={[peopleSelectedCredential]}
            searchPlaceholder="Search tickets…"
            onApply={(v) => setPeopleSelectedCredential(v[0] ?? 'All')}
          />

          {/* Results Header */}
          <div className="flex items-center justify-between px-1">
            <span className={`text-xs font-bold ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              {filteredPeople.length} {filteredPeople.length === 1 ? 'Tradesperson' : 'Tradespeople'} Found</span><SortSelect value={peopleSort} onChange={setPeopleSort} isDark={isDark} options={['newest','nearest','most_experienced']} /><span>
            </span>
            {(peopleSelectedTrade !== 'All' || peopleSelectedCounty !== 'All' || peopleSelectedRole !== 'all' || peopleMinExperience > 0 || peopleSelectedCredential !== 'All' || peopleSelectedAvailability !== 'All' || peopleSearchQuery) && (
              <button
                onClick={() => {
                  setPeopleSearchQuery('');
                  setPeopleSelectedTrade('All');
                  setPeopleSelectedCounty('All');
                  setPeopleSelectedRole('all'); setPeopleMinExperience(0);
                  setPeopleSelectedCredential('All');
                  setPeopleSelectedAvailability('All');
                  fetchPeople('');
                }}
                className="text-xs text-amber-500 hover:underline cursor-pointer font-semibold"
              >
                Reset Filters
              </button>
            )}
          </div>

          {/* People Cards Grid */}
          {isLoadingPeople ? (
            <div className={`p-8 text-center rounded-2xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <Loader2 className="w-8 h-8 animate-spin text-amber-500 mb-2"/>
              <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Searching tradespeople {pack.copy.acrossCountry}...
              </p>
            </div>
          ) : filteredPeople.length === 0 ? (
            <EmptyState
              title="No tradespeople found near you yet"
              description="Try your county or trade filters — or be the reason the next person joins: invite site colleagues and your local network starts with your crew."
              secondaryLabel="Show everyone"
              onSecondary={() => { setPeopleSearchQuery(''); setPeopleSelectedTrade('All'); setPeopleSelectedCounty('All'); setPeopleSelectedRole('all'); setPeopleMinExperience(0); setPeopleSelectedCredential('All'); setPeopleSelectedAvailability('All'); }}
              inviteUser={currentUser}
              inviteContext={`Join me on Crafted — I'm building our ${currentLocation.county} trade network for jobs, tools and stolen-gear alerts.`}
            />
          ) : (
            <div className="space-y-2.5">
              {filteredPeople.map((person) => {
                const isFollowing = Boolean(followingMap[person.id]);
                const initials = initialsFor(person.name);

                return (
                  <div
                    key={person.id}
                    className={`rounded-2xl p-3.5 border shadow-sm transition hover:border-amber-500/50 ${
                      isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between space-x-3">
                      {/* Avatar & Info */}
                      <button
                        onClick={() => onOpenUserProfile(person)}
                        className="flex items-start space-x-3 text-left cursor-pointer group flex-1 min-w-0"
                      >
                        {person.avatar ? (
                          <img
                            src={person.avatar}
                            alt={person.name}
                            className="w-12 h-12 rounded-xl object-cover border border-amber-500/30 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500 to-amber-700 text-slate-950 font-black text-sm flex items-center justify-center shrink-0 shadow-sm">
                            {initials}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center space-x-1.5 flex-wrap">
                            <span className={`text-sm font-bold group-hover:text-amber-500 transition truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                              {person.name}
                            </span>
                            {person.hasSafePass && (
                              <span
                                title={`${(credentialById(pack, 'site_safety')?.shortLabel ?? '')} listed`}
                                className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 shrink-0"
                              >
                                <ShieldCheck className="w-3 h-3 mr-0.5" />
                                {(credentialById(pack, 'site_safety')?.shortLabel ?? '')}
                              </span>
                            )}
                          </div>

                          <div className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'} truncate`}>
                            {person.handle?.startsWith('@') ? person.handle : `@${person.handle || ''}`} • <span className="font-semibold text-amber-500">{person.trade}</span>
                            {(person.secondaryTrades ?? []).length > 0 && <span> + {(person.secondaryTrades ?? []).join(', ')}</span>}
                          </div>
                          {person.headline && (
                            <div className={`text-xs truncate ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>{person.headline}</div>
                          )}
                          <div className="flex flex-wrap gap-1 mt-1">
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                              {tradeStatusShortLabel(pack, tradeStatusOf(person))}
                            </span>
                            {person.availability && person.availability !== 'not_specified' && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                                {AVAILABILITY_LABELS[person.availability]}
                              </span>
                            )}
                            {migrateLegacyCredentials(person, pack).slice(0, 4).map((r) => (
                              <span key={r.credentialId + (r.label ?? '')} className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold border ${isDark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                                {r.credentialId === 'custom' ? r.label : credentialShortLabel(pack, r.credentialId)}
                              </span>
                            ))}
                          </div>

                          <div className="flex items-center space-x-2 mt-1 text-[11px] text-slate-400 flex-wrap gap-y-1">
                            <span className="flex items-center space-x-0.5">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              <span>
                                {person.location?.town ? `${person.location.town}, Co. ${person.location.county}` : (person.location?.county || 'Ireland')}
                              </span>
                            </span>
                            <span>•</span>
                            <span>
                              {person.yearsExperience > 0
                                ? `${person.yearsExperience} yrs experience`
                                : tradeStatusOf(person) === 'apprentice'
                                ? `Apprentice (${person.apprenticePhase || 'Phase 1'})`
                                : tradeStatusLabel(pack, tradeStatusOf(person))}
                            </span>
                          </div>
                        </div>
                      </button>

                      {/* Action Buttons */}
                      <div className="flex flex-col sm:flex-row items-end sm:items-center space-y-1.5 sm:space-y-0 sm:space-x-1.5 shrink-0">
                        <button
                          onClick={() => handleToggleFollow(person)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1 cursor-pointer ${
                            isFollowing
                              ? isDark
                                ? 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
                                : 'bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200'
                              : 'bg-amber-500 text-slate-950 font-black hover:bg-amber-400 shadow'
                          }`}
                        >
                          {isFollowing ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Following</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Follow</span>
                            </>
                          )}
                        </button>

                        <button
                          onClick={() => handleStartMessageWithUser(person)}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer flex items-center space-x-1 ${
                            isDark
                              ? 'bg-slate-800 border-slate-700 text-slate-200 hover:text-white hover:bg-slate-700'
                              : 'bg-slate-50 border-slate-300 text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                          }`}
                          title="Send Direct Message"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-amber-500" />
                          <span className="hidden sm:inline">Message</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <LoadMoreButton hasMore={hasMorePeople} loading={isLoadingMorePeople} onClick={loadMorePeople} label="Load more tradespeople" />
        </div>
      )}

      {/* Modal: Create Post */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className={`border rounded-3xl max-w-lg w-full p-5 shadow-2xl relative max-h-[90vh] flex flex-col ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/40">
              <h3 className="text-base font-bold flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>Share Site Update or Technical Query</span>
              </h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePost} className="flex-1 overflow-y-auto py-3 space-y-3.5 pr-1 text-xs">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Tag a trade
                </label>
                <PickerField
                  ariaLabel="Tag trade discipline"
                  valueLabel={newTradeTag}
                  onClick={() => setPicker('postTrade')}
                />
                <PickerSheet
                  open={picker === 'postTrade'}
                  onClose={() => setPicker(null)}
                  title="Tag a trade"
                  groups={tradePickerGroups()}
                  selected={[newTradeTag]}
                  searchPlaceholder="Search trades…"
                  onApply={(v) => { if (v[0]) setNewTradeTag(v[0] as TradeType); }}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Your trade status
                </label>
                <select
                  value={newUserLevel}
                  onChange={(e) => setNewUserLevel(e.target.value)}
                  className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                >
                  {tradeStatusOptions(pack).map((status) => (
                    <option key={status.id} value={status.label}>{status.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <textarea
                  rows={4}
                  placeholder="Describe the job, conduit runs, press-fit fittings, timber details, or site challenges..."
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  className={`w-full border rounded-xl p-3 text-xs leading-relaxed focus:outline-none focus:border-amber-500 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-500' : 'bg-slate-100 border-slate-300 text-slate-900 placeholder-slate-400'
                  }`}
                  required
                />
              </div>

              {/* Media Upload Box with 2 Buttons: Camera and Gallery */}
              <div
                className={`border border-dashed rounded-2xl p-4 text-center space-y-3 ${
                  isDark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-300 bg-slate-50'
                }`}
              >
                {/* Hidden File Inputs: Photo Camera, Video Camera (30s), and Gallery */}
                <input
                  type="file"
                  ref={cameraInputRef}
                  accept="image/*"
                  capture="environment"
                  onChange={handleFilePick}
                  className="sr-only absolute w-px h-px opacity-0"
                />
                <input
                  type="file"
                  ref={galleryInputRef}
                  accept="video/*"
                  capture="environment"
                  onChange={handleFilePick}
                  className="sr-only absolute w-px h-px opacity-0"
                />
                <input
                  type="file"
                  id="gallery-picker-input"
                  accept="image/*,video/*"
                  onChange={handleFilePick}
                  className="sr-only absolute w-px h-px opacity-0"
                />

                <div className="grid grid-cols-3 gap-2">
                  {/* Photo Camera Button */}
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className={`flex flex-col items-center justify-center p-2.5 border rounded-xl cursor-pointer transition ${
                      selectedMediaType === 'image'
                        ? 'border-amber-500 bg-amber-500/10 text-amber-500'
                        : isDark
                        ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                        : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Camera className="w-4 h-4 mb-1 text-amber-500" />
                    <span className="font-bold text-[11px]">Take Photo</span>
                    <span className={`text-[9px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Camera Capture</span>
                  </button>

                  {/* Video Camera Button (30s Limit) */}
                  <button
                    type="button"
                    onClick={() => {
                      if (galleryInputRef.current) {
                        galleryInputRef.current.click();
                      }
                    }}
                    className={`flex flex-col items-center justify-center p-2.5 border rounded-xl cursor-pointer transition ${
                      selectedMediaType === 'video'
                        ? 'border-amber-500 bg-amber-500/10 text-amber-500'
                        : isDark
                        ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                        : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Camera className="w-4 h-4 mb-1 text-red-400" />
                    <span className="font-bold text-[11px]">Record 30s Video</span>
                    <span className={`text-[9px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Max 30s Clip</span>
                  </button>

                  {/* Gallery Button */}
                  <button
                    type="button"
                    onClick={() => {
                      const input = document.getElementById('gallery-picker-input');
                      if (input) input.click();
                    }}
                    className={`flex flex-col items-center justify-center p-2.5 border rounded-xl cursor-pointer transition ${
                      selectedMediaType !== 'none'
                        ? 'border-amber-500 bg-amber-500/10 text-amber-500'
                        : isDark
                        ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                        : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <FolderOpen className="w-4 h-4 mb-1 text-sky-400" />
                    <span className="font-bold text-[11px]">From Gallery</span>
                    <span className={`text-[9px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Photos & Videos</span>
                  </button>
                </div>

                {isProcessingMedia && (
                  <div className="text-amber-500 text-xs font-semibold animate-pulse">
                    Processing media file...
                  </div>
                )}

                {mediaStatusMsg && (
                  <div className="text-emerald-500 text-xs font-semibold bg-emerald-500/15 p-2 rounded-xl">
                    {mediaStatusMsg}
                  </div>
                )}

                {mediaError && (
                  <div className="text-red-400 text-xs font-semibold bg-red-500/15 p-2 rounded-xl flex items-center justify-center space-x-1">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{mediaError}</span>
                  </div>
                )}

                {mediaUrls.length > 0 && (
                  <div className="relative mt-2 rounded-xl overflow-hidden max-h-48 bg-slate-950 border border-slate-700">
                    {selectedMediaType === 'video' ? (
                      <video src={mediaUrls[0]} controls className="w-full max-h-48 object-contain" />
                    ) : (
                      <img src={mediaUrls[0]} alt="Preview" className="w-full max-h-48 object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrls([]);
                        setSelectedMediaType('none');
                        setVideoDuration(undefined);
                        setMediaStatusMsg(null);
                      }}
                      className="absolute top-2 right-2 bg-black/80 text-white p-1 rounded-full hover:bg-red-600 transition"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-700/40">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newContent.trim() || isProcessingMedia}
                  className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold px-5 py-2 rounded-xl text-xs transition cursor-pointer shadow-md"
                >
                  Publish to Trade Feed
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};