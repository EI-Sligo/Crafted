import {
  UserProfile,
  Post,
  PostComment,
  MarketplaceItem,
  StolenGearAlert,
  Conversation,
  ChatMessage,
  GeoLocation,
  JobListing,
  CustomUserGroup,
  CourseListing,
} from '../types';
import { IRISH_LOCATIONS } from '../data/locations';
import { healLocation } from '../utils/locationHeal';

export interface DemoSeedData {
  INITIAL_CURRENT_USER: UserProfile;
  INITIAL_USERS: UserProfile[];
  INITIAL_POSTS: Post[];
  INITIAL_COMMENTS: PostComment[];
  INITIAL_MARKETPLACE: MarketplaceItem[];
  INITIAL_STOLEN_ALERTS: StolenGearAlert[];
  INITIAL_CONVERSATIONS: Conversation[];
  INITIAL_MESSAGES: { [conversationId: string]: ChatMessage[] };
  INITIAL_JOBS: JobListing[];
  INITIAL_CUSTOM_GROUPS: CustomUserGroup[];
  INITIAL_COURSES: CourseListing[];
}

let demoSeed: DemoSeedData | null = null;

/**
 * Demo seed data is injected by main.tsx only in demo builds. Live builds
 * never import seedData.ts, so fictional people/listings are not shipped in
 * the live JavaScript bundle and can never be mistaken for real content.
 */
export function setDemoSeedData(seed: DemoSeedData): void {
  demoSeed = seed;
  notifyStoreChange();
}

function demoData(): DemoSeedData | null {
  return APP_CONFIG.IS_DEMO ? demoSeed : null;
}
import { isWithin50KmRadius, calculateHaversineDistanceKm } from '../utils/calculations';
import { APP_CONFIG } from '../config/appConfig';
import { uploadImageFile, uploadVideoFile } from './mediaUpload';
import {
  PageParams,
  DEFAULT_PAGE_SIZE,
  MESSAGES_PAGE_SIZE,
  slicePage,
  sliceLatestPage,
} from '../utils/pagination';
import { normalizeTradeStatus } from '../utils/tradeStatus';

const STORAGE_KEYS = {
  CURRENT_USER: 'crafted_current_user_v3',
  USERS: 'crafted_users_v3',
  POSTS: 'crafted_posts_v3',
  COMMENTS: 'crafted_comments_v3',
  MARKETPLACE: 'crafted_marketplace_v3',
  STOLEN_ALERTS: 'crafted_stolen_alerts_v3',
  CONVERSATIONS: 'crafted_conversations_v3',
  MESSAGES: 'crafted_messages_v3',
  JOBS: 'crafted_jobs_v3',
  CUSTOM_GROUPS: 'crafted_custom_groups_v3',
  NOTIFICATIONS_ENABLED: 'crafted_notifications_enabled_v3',
  LOCATION_PREFS: 'crafted_location_prefs_v3',
  APP_MODE: 'crafted_app_mode_v2',
  LIVE_POSTS: 'crafted_live_posts_v2',
  LIVE_JOBS: 'crafted_live_jobs_v2',
  LIVE_MARKETPLACE: 'crafted_live_marketplace_v2',
  LIVE_STOLEN_ALERTS: 'crafted_live_stolen_alerts_v2',
  LIVE_CURRENT_USER: 'crafted_live_current_user_v2',
  LIVE_USERS: 'crafted_live_users_v2',
  LIVE_CUSTOM_GROUPS: 'crafted_live_custom_groups_v2',
  LIVE_CONVERSATIONS: 'crafted_live_conversations_v2',
  LIVE_MESSAGES: 'crafted_live_messages_v2',
  LIVE_COMMENTS: 'crafted_live_comments_v2',
  COURSES: 'crafted_courses_v3',
  LIVE_COURSES: 'crafted_live_courses_v2',
};



export const BLANK_LIVE_USER: UserProfile = {
  id: 'live_user_unregistered',
  name: 'New Tradesperson',
  handle: '@new_tradesperson',
  trade: 'General Contractor',
  tradeStatus: 'experienced_tradesperson',
  testimonials: [],
  accountType: 'personal',
  hasSafePass: false,
  hasCifBadge: false,
  avatar: '',
  phone: '',
  email: '',
  location: IRISH_LOCATIONS[0],
  followingUserIds: [],
  followersCount: 0,
  bio: 'Live profile not registered yet. Complete registration to unlock the live network.',
  yearsExperience: 0,
  certifications: [],
  portfolio: [],
  workHistory: [],
};

// Event listener for in-memory reactive updates across components
type Listener = () => void;
const listeners: Set<Listener> = new Set();

export function subscribeToStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyStoreChange(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error('Store subscriber error', e);
    }
  });
}

/**
 * @deprecated Use `uploadImageFile` from `./mediaUpload` directly — it
 * returns `{ url, thumbnailUrl }`. Kept for compatibility: compresses and
 * uploads the image, returning the stored URL (a local data URL only in
 * the offline demo edition; never base64 in live).
 */
export async function compressImageFile(file: File, maxDimension = 1600, quality = 0.8): Promise<string> {
  const { url } = await uploadImageFile(file, { maxDimension, quality });
  return url;
}

/**
 * @deprecated Use `uploadVideoFile` from `./mediaUpload` directly.
 * Validates (<=15MB, <=30s) and uploads the video; `dataUrl` is kept as
 * the field name for compatibility but holds the stored URL in live
 * (a local data URL only in the offline demo edition).
 */
export async function validateAndProcessVideoFile(
  file: File,
  maxDurationSeconds = 30
): Promise<{ isValid: boolean; dataUrl: string; durationSeconds: number; error?: string }> {
  try {
    const { url, durationSeconds } = await uploadVideoFile(file);
    if (durationSeconds !== undefined && durationSeconds > maxDurationSeconds) {
      return {
        isValid: false,
        dataUrl: '',
        durationSeconds,
        error: `Video duration is ${Math.round(durationSeconds)}s. On-site work videos must be ${maxDurationSeconds} seconds or less.`,
      };
    }
    return { isValid: true, dataUrl: url, durationSeconds: durationSeconds ?? 0 };
  } catch (err: any) {
    return {
      isValid: false,
      dataUrl: '',
      durationSeconds: 0,
      error: err?.message || 'Failed to process video file.',
    };
  }
}

// Storage helpers
export const storageService = {
  isDemoEnabled(): boolean {
    return APP_CONFIG.ALLOW_DEMO_SANDBOX && APP_CONFIG.EDITION !== 'live';
  },

  getAppMode(): 'demo' | 'live' {
    if (APP_CONFIG.EDITION === 'live') return 'live';
    if (APP_CONFIG.EDITION === 'demo') return 'demo';
    if (!this.isDemoEnabled()) return 'live';
    try {
      const mode = localStorage.getItem(STORAGE_KEYS.APP_MODE);
      if (mode === 'live' || mode === 'demo') return mode;
    } catch (e) {
      console.error(e);
    }
    return 'live'; // Default to live mode for production and real user accounts
  },

  setAppMode(mode: 'demo' | 'live'): void {
    if (!this.isDemoEnabled() && mode === 'demo') return;
    localStorage.setItem(STORAGE_KEYS.APP_MODE, mode);
    notifyStoreChange();
  },

  getCurrentUser(): UserProfile {
    try {
      const isLive = this.getAppMode() === 'live';
      const key = isLive ? STORAGE_KEYS.LIVE_CURRENT_USER : STORAGE_KEYS.CURRENT_USER;
      const raw = localStorage.getItem(key);
      if (raw) {
        const user = JSON.parse(raw);
        // Sanitize any demo following IDs in live mode
        if (isLive && user && Array.isArray(user.followingUserIds)) {
          const DEMO_IDS = new Set(['usr_me', 'usr_1', 'usr_2', 'usr_3', 'usr_4', 'usr_sisk', 'usr_makita', 'usr_chloe']);
          if (user.followingUserIds.some((id: string) => DEMO_IDS.has(id))) {
            user.followingUserIds = user.followingUserIds.filter((id: string) => !DEMO_IDS.has(id));
            localStorage.setItem(key, JSON.stringify(user));
          }
        }
        if (user?.location) user.location = healLocation(user.location);
        return normalizeTradeStatus(user);
      }
      if (isLive) return BLANK_LIVE_USER;
    } catch (e) {
      console.error(e);
    }
    return normalizeTradeStatus(demoData()?.INITIAL_CURRENT_USER ?? BLANK_LIVE_USER);
  },

  hasLiveProfile(): boolean {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LIVE_CURRENT_USER);
      return !!raw;
    } catch {
      return false;
    }
  },

  updateCurrentUser(input: UserProfile): void {
    const user = normalizeTradeStatus(input?.location ? { ...input, location: healLocation(input.location) } : input);
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_CURRENT_USER : STORAGE_KEYS.CURRENT_USER;
    const usersKey = isLive ? STORAGE_KEYS.LIVE_USERS : STORAGE_KEYS.USERS;

    // In live mode, ensure demo IDs are never in followingUserIds
    if (isLive && Array.isArray(user.followingUserIds)) {
      const DEMO_IDS = new Set(['usr_me', 'usr_1', 'usr_2', 'usr_3', 'usr_4', 'usr_sisk', 'usr_makita', 'usr_chloe']);
      user.followingUserIds = user.followingUserIds.filter((id) => !DEMO_IDS.has(id));
    }

    localStorage.setItem(key, JSON.stringify(user));
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === user.id);
    if (idx >= 0) {
      users[idx] = user;
    } else {
      users.push(user);
    }
    localStorage.setItem(usersKey, JSON.stringify(users));
    notifyStoreChange();
  },

  getUsers(page?: PageParams): UserProfile[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_USERS : STORAGE_KEYS.USERS;
    let all: UserProfile[] | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) all = JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    if (!all) all = isLive ? [] : (demoData()?.INITIAL_USERS ?? []);
    const normalized = all.map(normalizeTradeStatus);
    // No page params = full local list (internal callers); with params, one page.
    return page ? slicePage(normalized, page).items : normalized;
  },

  getUserById(userId: string): UserProfile | undefined {
    return this.getUsers().find((u) => u.id === userId);
  },

  // Following logic
  followUser(targetUserId: string): void {
    const isLive = this.getAppMode() === 'live';
    const usersKey = isLive ? STORAGE_KEYS.LIVE_USERS : STORAGE_KEYS.USERS;
    const user = this.getCurrentUser();
    if (!user.followingUserIds.includes(targetUserId)) {
      user.followingUserIds.push(targetUserId);
      this.updateCurrentUser(user);

      // Also increment follower count on target user
      const users = this.getUsers();
      const target = users.find((u) => u.id === targetUserId);
      if (target) {
        target.followersCount = (target.followersCount || 0) + 1;
        localStorage.setItem(usersKey, JSON.stringify(users));
      }
      notifyStoreChange();
    }
  },

  unfollowUser(targetUserId: string): void {
    const isLive = this.getAppMode() === 'live';
    const usersKey = isLive ? STORAGE_KEYS.LIVE_USERS : STORAGE_KEYS.USERS;
    const user = this.getCurrentUser();
    user.followingUserIds = user.followingUserIds.filter((id) => id !== targetUserId);
    this.updateCurrentUser(user);

    const users = this.getUsers();
    const target = users.find((u) => u.id === targetUserId);
    if (target && target.followersCount && target.followersCount > 0) {
      target.followersCount -= 1;
      localStorage.setItem(usersKey, JSON.stringify(users));
    }
    notifyStoreChange();
  },

  isFollowing(targetUserId: string): boolean {
    const user = this.getCurrentUser();
    return user.followingUserIds.includes(targetUserId);
  },

  endorseSkill(targetUserId: string, skillName: string, endorserUserId: string): UserProfile | undefined {
    const users = this.getUsers();
    let target = users.find((u) => u.id === targetUserId);
    const currentUser = this.getCurrentUser();

    if (!target && currentUser.id === targetUserId) {
      target = currentUser;
    }

    if (!target) return undefined;

    const skills = target.skills ? [...target.skills] : [];
    const existingIndex = skills.findIndex((s) => s.skill.toLowerCase() === skillName.toLowerCase());

    if (existingIndex >= 0) {
      const endorsers = [...skills[existingIndex].endorserUserIds];
      const endorserIdx = endorsers.indexOf(endorserUserId);
      if (endorserIdx >= 0) {
        // Toggle off endorsement
        endorsers.splice(endorserIdx, 1);
      } else {
        // Add endorsement
        endorsers.push(endorserUserId);
      }
      skills[existingIndex] = {
        ...skills[existingIndex],
        endorserUserIds: endorsers,
      };
    } else {
      // Add new skill with first endorsement
      skills.push({
        skill: skillName,
        endorserUserIds: [endorserUserId],
      });
    }

    target.skills = skills;

    const idx = users.findIndex((u) => u.id === target.id);
    if (idx >= 0) {
      users[idx] = target;
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
    }
    if (currentUser.id === target.id) {
      this.updateCurrentUser(target);
    }
    notifyStoreChange();
    return target;
  },

  addCustomSkill(targetUserId: string, skillName: string): UserProfile | undefined {
    const users = this.getUsers();
    let target = users.find((u) => u.id === targetUserId);
    const currentUser = this.getCurrentUser();

    if (!target && currentUser.id === targetUserId) {
      target = currentUser;
    }

    if (!target) return undefined;

    const skills = target.skills ? [...target.skills] : [];
    if (!skills.some((s) => s.skill.toLowerCase() === skillName.toLowerCase())) {
      skills.push({
        skill: skillName,
        endorserUserIds: [],
      });
      target.skills = skills;

      const idx = users.findIndex((u) => u.id === target.id);
      if (idx >= 0) {
        users[idx] = target;
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
      }
      if (currentUser.id === target.id) {
        this.updateCurrentUser(target);
      }
      notifyStoreChange();
    }
    return target;
  },

  // Custom Groups logic
  getCustomGroups(): CustomUserGroup[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_CUSTOM_GROUPS : STORAGE_KEYS.CUSTOM_GROUPS;
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    return isLive ? [] : (demoData()?.INITIAL_CUSTOM_GROUPS ?? []);
  },

  createCustomGroup(name: string, description?: string, initialMemberIds: string[] = []): CustomUserGroup {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_CUSTOM_GROUPS : STORAGE_KEYS.CUSTOM_GROUPS;
    const user = this.getCurrentUser();
    const groups = this.getCustomGroups();
    const newGroup: CustomUserGroup = {
      id: `grp_${Date.now()}`,
      creatorId: user.id,
      name: name.trim(),
      description: description?.trim(),
      memberUserIds: initialMemberIds,
      createdAt: 'Just now',
    };
    groups.unshift(newGroup);
    localStorage.setItem(key, JSON.stringify(groups));
    notifyStoreChange();
    return newGroup;
  },

  deleteCustomGroup(groupId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_CUSTOM_GROUPS : STORAGE_KEYS.CUSTOM_GROUPS;
    const groups = this.getCustomGroups().filter((g) => g.id !== groupId);
    localStorage.setItem(key, JSON.stringify(groups));
    notifyStoreChange();
  },

  addUserToCustomGroup(groupId: string, userId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_CUSTOM_GROUPS : STORAGE_KEYS.CUSTOM_GROUPS;
    const groups = this.getCustomGroups();
    const grp = groups.find((g) => g.id === groupId);
    if (grp && !grp.memberUserIds.includes(userId)) {
      grp.memberUserIds.push(userId);
      localStorage.setItem(key, JSON.stringify(groups));
      notifyStoreChange();
    }
  },

  removeUserFromCustomGroup(groupId: string, userId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_CUSTOM_GROUPS : STORAGE_KEYS.CUSTOM_GROUPS;
    const groups = this.getCustomGroups();
    const grp = groups.find((g) => g.id === groupId);
    if (grp) {
      grp.memberUserIds = grp.memberUserIds.filter((id) => id !== userId);
      localStorage.setItem(key, JSON.stringify(groups));
      notifyStoreChange();
    }
  },

  // Posts logic
  getPosts(page?: PageParams): Post[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    let all: Post[] | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) all = JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    if (!all) all = isLive ? [] : (demoData()?.INITIAL_POSTS ?? []);
    // No page params = full local list (internal callers); with params, one page.
    return page ? slicePage(all, page).items : all;
  },

  createPost(newPostData: Omit<Post, 'id' | 'createdAt' | 'likes' | 'commentsCount'>): Post {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    const posts = this.getPosts();
    const post: Post = {
      ...newPostData,
      id: `post_${Date.now()}`,
      createdAt: 'Just now',
      likes: 0,
      isLiked: false,
      viewsCount: 15,
      commentsCount: 0,
    };
    posts.unshift(post);
    localStorage.setItem(key, JSON.stringify(posts));
    notifyStoreChange();
    return post;
  },

  updatePostId(oldId: string, newId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    const posts = this.getPosts().map((p) => (p.id === oldId ? { ...p, id: newId } : p));
    localStorage.setItem(key, JSON.stringify(posts));
    notifyStoreChange();
  },

  deletePost(postId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    const posts = this.getPosts().filter((p) => p.id !== postId);
    localStorage.setItem(key, JSON.stringify(posts));

    const comments = this.getComments().filter((c) => c.postId !== postId);
    localStorage.setItem(STORAGE_KEYS.COMMENTS, JSON.stringify(comments));

    notifyStoreChange();
  },

  editPost(postId: string, content: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    const posts = this.getPosts();
    const post = posts.find((p) => p.id === postId);
    if (post) {
      post.content = content;
      localStorage.setItem(key, JSON.stringify(posts));
      notifyStoreChange();
    }
  },

  toggleLikePost(postId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    const posts = this.getPosts();
    const post = posts.find((p) => p.id === postId);
    if (post) {
      if (post.isLiked || post.likedByCurrentUser) {
        post.likes = Math.max(0, (post.likes || 1) - 1);
        post.isLiked = false;
        post.likedByCurrentUser = false;
        post.likesCount = post.likes;
      } else {
        post.likes = (post.likes || 0) + 1;
        post.isLiked = true;
        post.likedByCurrentUser = true;
        post.likesCount = post.likes;
      }
      localStorage.setItem(key, JSON.stringify(posts));
      notifyStoreChange();
    }
  },

  likePost(postId: string): void {
    this.toggleLikePost(postId);
  },

  /** Set exact like state (server truth / optimistic rollback). */
  setPostLike(postId: string, liked: boolean, count: number): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    const posts = this.getPosts();
    const post = posts.find((p) => p.id === postId);
    if (post) {
      post.isLiked = liked;
      post.likedByCurrentUser = liked;
      post.likes = Math.max(0, count);
      post.likesCount = post.likes;
      localStorage.setItem(key, JSON.stringify(posts));
      notifyStoreChange();
    }
  },

  getComments(): PostComment[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_COMMENTS : STORAGE_KEYS.COMMENTS;
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    return isLive ? [] : (demoData()?.INITIAL_COMMENTS ?? []);
  },

  getCommentsForPost(postId: string): PostComment[] {
    return this.getComments().filter((c) => c.postId === postId);
  },

  addComment(postId: string, text: string): PostComment {
    const isLive = this.getAppMode() === 'live';
    const commentsKey = isLive ? STORAGE_KEYS.LIVE_COMMENTS : STORAGE_KEYS.COMMENTS;
    const postsKey = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    const user = this.getCurrentUser();
    const comments = this.getComments();
    const comment: PostComment = {
      id: `comm_${Date.now()}`,
      postId,
      userId: user.id,
      userName: user.name,
      userAvatar: user.avatar,
      userTrade: user.trade,
      text,
      createdAt: 'Just now',
    };
    comments.push(comment);
    localStorage.setItem(commentsKey, JSON.stringify(comments));

    const posts = this.getPosts();
    const post = posts.find((p) => p.id === postId);
    if (post) {
      post.commentsCount += 1;
      localStorage.setItem(postsKey, JSON.stringify(posts));
    }

    notifyStoreChange();
    return comment;
  },

  deleteComment(commentId: string): void {
    const isLive = this.getAppMode() === 'live';
    const commentsKey = isLive ? STORAGE_KEYS.LIVE_COMMENTS : STORAGE_KEYS.COMMENTS;
    const postsKey = isLive ? STORAGE_KEYS.LIVE_POSTS : STORAGE_KEYS.POSTS;
    const comments = this.getComments();
    const commentToDelete = comments.find((c) => c.id === commentId);
    if (!commentToDelete) return;

    const remaining = comments.filter((c) => c.id !== commentId);
    localStorage.setItem(commentsKey, JSON.stringify(remaining));

    const posts = this.getPosts();
    const post = posts.find((p) => p.id === commentToDelete.postId);
    if (post && post.commentsCount > 0) {
      post.commentsCount -= 1;
      localStorage.setItem(postsKey, JSON.stringify(posts));
    }

    notifyStoreChange();
  },

  editComment(commentId: string, text: string): void {
    const isLive = this.getAppMode() === 'live';
    const commentsKey = isLive ? STORAGE_KEYS.LIVE_COMMENTS : STORAGE_KEYS.COMMENTS;
    const comments = this.getComments();
    const comment = comments.find((c) => c.id === commentId);
    if (comment) {
      comment.text = text;
      localStorage.setItem(commentsKey, JSON.stringify(comments));
      notifyStoreChange();
    }
  },

  // Jobs logic
  getJobs(page?: PageParams): JobListing[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_JOBS : STORAGE_KEYS.JOBS;
    let all: JobListing[] | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) all = JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    if (!all) all = isLive ? [] : (demoData()?.INITIAL_JOBS ?? []);
    // No page params = full local list (internal callers); with params, one page.
    return page ? slicePage(all, page).items : all;
  },

  createJob(jobData: Omit<JobListing, 'id' | 'createdAt' | 'applicationsCount'>): JobListing {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_JOBS : STORAGE_KEYS.JOBS;
    const jobs = this.getJobs();
    const job: JobListing = {
      ...jobData,
      id: `job_${Date.now()}`,
      createdAt: 'Just now',
      applicationsCount: 0,
    };
    if (job.isFeatured) {
      jobs.unshift(job);
    } else {
      const featured = jobs.filter((j) => j.isFeatured);
      const regular = jobs.filter((j) => !j.isFeatured);
      jobs.length = 0;
      jobs.push(...featured, job, ...regular);
    }
    localStorage.setItem(key, JSON.stringify(jobs));
    notifyStoreChange();
    return job;
  },

  deleteJob(jobId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_JOBS : STORAGE_KEYS.JOBS;
    const jobs = this.getJobs().filter((j) => j.id !== jobId);
    localStorage.setItem(key, JSON.stringify(jobs));
    notifyStoreChange();
  },

  editJob(jobId: string, updatedData: Partial<JobListing>): JobListing | undefined {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_JOBS : STORAGE_KEYS.JOBS;
    const jobs = this.getJobs();
    const idx = jobs.findIndex((j) => j.id === jobId);
    if (idx >= 0) {
      const { status, tier, isFeatured, applicationsCount, employerId, id, createdAt, ...safe } = updatedData as any;
      jobs[idx] = { ...jobs[idx], ...safe };
      localStorage.setItem(key, JSON.stringify(jobs));
      notifyStoreChange();
      return jobs[idx];
    }
    return undefined;
  },

  getCourses(page?: PageParams): CourseListing[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_COURSES : STORAGE_KEYS.COURSES;
    let all: CourseListing[] | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) all = JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    if (!all) all = isLive ? [] : (demoData()?.INITIAL_COURSES ?? []);
    // No page params = full local list (internal callers); with params, one page.
    return page ? slicePage(all, page).items : all;
  },

  createCourse(courseData: Omit<CourseListing, 'id' | 'createdAt'>): CourseListing {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_COURSES : STORAGE_KEYS.COURSES;
    const courses = this.getCourses();
    const course: CourseListing = {
      ...courseData,
      id: `course_${Date.now()}`,
      createdAt: 'Just now',
    };
    courses.unshift(course);
    localStorage.setItem(key, JSON.stringify(courses));
    notifyStoreChange();
    return course;
  },

  editCourse(courseId: string, updatedData: Partial<CourseListing>): CourseListing | undefined {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_COURSES : STORAGE_KEYS.COURSES;
    const courses = this.getCourses();
    const idx = courses.findIndex((c) => c.id === courseId);
    if (idx >= 0) {
      const { providerId, id, createdAt, ...safe } = updatedData as any;
      courses[idx] = { ...courses[idx], ...safe };
      localStorage.setItem(key, JSON.stringify(courses));
      notifyStoreChange();
      return courses[idx];
    }
    return undefined;
  },

  deleteCourse(courseId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_COURSES : STORAGE_KEYS.COURSES;
    const courses = this.getCourses().filter((c) => c.id !== courseId);
    localStorage.setItem(key, JSON.stringify(courses));
    notifyStoreChange();
  },

  applyForJob(jobId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_JOBS : STORAGE_KEYS.JOBS;
    const jobs = this.getJobs();
    const job = jobs.find((j) => j.id === jobId);
    if (job) {
      job.applicationsCount += 1;
      localStorage.setItem(key, JSON.stringify(jobs));
      notifyStoreChange();
    }
  },

  // Marketplace logic
  getMarketplaceItems(page?: PageParams): MarketplaceItem[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_MARKETPLACE : STORAGE_KEYS.MARKETPLACE;
    let all: MarketplaceItem[] | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) all = JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    if (!all) all = isLive ? [] : (demoData()?.INITIAL_MARKETPLACE ?? []);
    // No page params = full local list (internal callers); with params, one page.
    return page ? slicePage(all, page).items : all;
  },

  createMarketplaceItem(itemData: Omit<MarketplaceItem, 'id' | 'createdAt'>): MarketplaceItem {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_MARKETPLACE : STORAGE_KEYS.MARKETPLACE;
    const items = this.getMarketplaceItems();
    const item: MarketplaceItem = {
      ...itemData,
      id: `mkt_${Date.now()}`,
      createdAt: 'Just now',
    };
    if (item.isBoosted || item.tier !== 'standard') {
      items.unshift(item);
    } else {
      const boosted = items.filter((i) => i.isBoosted || i.tier !== 'standard');
      const normal = items.filter((i) => !i.isBoosted && i.tier === 'standard');
      items.length = 0;
      items.push(...boosted, item, ...normal);
    }
    localStorage.setItem(key, JSON.stringify(items));
    notifyStoreChange();
    return item;
  },

  /**
   * After a live insert succeeds, the local copy must adopt the server id.
   * Otherwise localStorage keeps a temp-id copy next to the synced server
   * copy and both render (duplicate draft + public-looking card).
   */
  rekeyLocalMarketplaceItem(oldId: string, newId: string, status?: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_MARKETPLACE : STORAGE_KEYS.MARKETPLACE;
    const items = this.getMarketplaceItems().filter((i) => i.id !== newId);
    const idx = items.findIndex((i) => i.id === oldId);
    if (idx >= 0) items[idx] = { ...items[idx], id: newId, ...(status ? { status: status as any } : {}) };
    localStorage.setItem(key, JSON.stringify(items));
    notifyStoreChange();
  },

  rekeyLocalJob(oldId: string, newId: string, status?: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_JOBS : STORAGE_KEYS.JOBS;
    const jobs = this.getJobs().filter((j) => j.id !== newId);
    const idx = jobs.findIndex((j) => j.id === oldId);
    if (idx >= 0) jobs[idx] = { ...jobs[idx], id: newId, ...(status ? { status: status as any } : {}) };
    localStorage.setItem(key, JSON.stringify(jobs));
    notifyStoreChange();
  },

  boostMarketplaceItem(itemId: string, tier: 'boosted' | 'premium' = 'boosted'): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_MARKETPLACE : STORAGE_KEYS.MARKETPLACE;
    const items = this.getMarketplaceItems();
    const item = items.find((i) => i.id === itemId);
    if (item) {
      item.isBoosted = true;
      item.tier = tier;
      const expireDate = new Date();
      expireDate.setDate(expireDate.getDate() + (tier === 'premium' ? 14 : 7));
      item.boostExpiresAt = expireDate.toISOString();
      const remaining = items.filter((i) => i.id !== itemId);
      localStorage.setItem(key, JSON.stringify([item, ...remaining]));
      notifyStoreChange();
    }
  },

  deleteMarketplaceItem(itemId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_MARKETPLACE : STORAGE_KEYS.MARKETPLACE;
    const items = this.getMarketplaceItems().filter((i) => i.id !== itemId);
    localStorage.setItem(key, JSON.stringify(items));
    notifyStoreChange();
  },

  editMarketplaceItem(itemId: string, updatedData: Partial<MarketplaceItem>): MarketplaceItem | undefined {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_MARKETPLACE : STORAGE_KEYS.MARKETPLACE;
    const items = this.getMarketplaceItems();
    const idx = items.findIndex((i) => i.id === itemId);
    if (idx >= 0) {
      const { status, tier, isBoosted, boostExpiresAt, sellerId, id, createdAt, ...safe } = updatedData as any;
      items[idx] = { ...items[idx], ...safe };
      localStorage.setItem(key, JSON.stringify(items));
      notifyStoreChange();
      return items[idx];
    }
    return undefined;
  },

  // Stolen Gear Alerts
  getStolenAlerts(page?: PageParams): StolenGearAlert[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_STOLEN_ALERTS : STORAGE_KEYS.STOLEN_ALERTS;
    let all: StolenGearAlert[] | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) all = JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    if (!all) all = isLive ? [] : (demoData()?.INITIAL_STOLEN_ALERTS ?? []);
    // No page params = full local list (internal callers); with params, one page.
    return page ? slicePage(all, page).items : all;
  },

  createStolenAlert(data: Omit<StolenGearAlert, 'id' | 'status' | 'sightingsCount'>): StolenGearAlert {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_STOLEN_ALERTS : STORAGE_KEYS.STOLEN_ALERTS;
    const alerts = this.getStolenAlerts();
    const alert: StolenGearAlert = {
      ...data,
      id: `stolen_${Date.now()}`,
      status: 'ACTIVE_ALERT',
      sightingsCount: 0,
    };
    alerts.unshift(alert);
    localStorage.setItem(key, JSON.stringify(alerts));
    notifyStoreChange();
    return alert;
  },

  rekeyLocalStolenAlert(oldId: string, newId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_STOLEN_ALERTS : STORAGE_KEYS.STOLEN_ALERTS;
    const alerts = this.getStolenAlerts().filter((a) => a.id !== newId);
    const idx = alerts.findIndex((a) => a.id === oldId);
    if (idx >= 0) alerts[idx] = { ...alerts[idx], id: newId };
    localStorage.setItem(key, JSON.stringify(alerts));
    notifyStoreChange();
  },

  deleteStolenAlert(alertId: string): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_STOLEN_ALERTS : STORAGE_KEYS.STOLEN_ALERTS;
    localStorage.setItem(key, JSON.stringify(this.getStolenAlerts().filter((a) => a.id !== alertId)));
    notifyStoreChange();
  },

  reportSighting(alertId: string): void {
    const alerts = this.getStolenAlerts();
    const alert = alerts.find((a) => a.id === alertId);
    if (alert) {
      alert.sightingsCount += 1;
      localStorage.setItem(STORAGE_KEYS.STOLEN_ALERTS, JSON.stringify(alerts));
      notifyStoreChange();
    }
  },

  /** Sync local cache to the server's alert list so counts never go stale. */
  replaceStolenAlerts(alerts: StolenGearAlert[]): void {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_STOLEN_ALERTS : STORAGE_KEYS.STOLEN_ALERTS;
    localStorage.setItem(key, JSON.stringify(alerts));
    notifyStoreChange();
  },

  getNearbyStolenAlerts(userLocation: GeoLocation, radiusKm = 50, source?: StolenGearAlert[]): { alert: StolenGearAlert; distanceKm: number }[] {
    const alerts = (source ?? this.getStolenAlerts()).filter((a) => a.status === 'ACTIVE_ALERT');
    return alerts
      .map((alert) => {
        const distanceKm = calculateHaversineDistanceKm(
          { latitude: userLocation.latitude, longitude: userLocation.longitude },
          { latitude: alert.theftLocation.latitude, longitude: alert.theftLocation.longitude }
        );
        return { alert, distanceKm };
      })
      .filter((item) => {
        if (item.alert.tier === 'national') return true;
        if (item.alert.tier === 'regional') return item.distanceKm <= 150.0;
        return item.distanceKm <= radiusKm;
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  },

  // Messaging & Conversations
  getConversations(): Conversation[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_CONVERSATIONS : STORAGE_KEYS.CONVERSATIONS;
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
    return isLive ? [] : (demoData()?.INITIAL_CONVERSATIONS ?? []);
  },

  getMessages(conversationId: string, page?: PageParams): ChatMessage[] {
    const isLive = this.getAppMode() === 'live';
    const key = isLive ? STORAGE_KEYS.LIVE_MESSAGES : STORAGE_KEYS.MESSAGES;
    let all: ChatMessage[] | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const map = JSON.parse(raw);
        all = map[conversationId] || [];
      }
    } catch (e) {
      console.error(e);
    }
    if (!all) all = isLive ? [] : (demoData()?.INITIAL_MESSAGES[conversationId] || []);
    // With page params: latest page (offset counts back from newest).
    return page ? sliceLatestPage(all, page, MESSAGES_PAGE_SIZE).items : all;
  },

  sendMessage(
    conversationId: string,
    senderId: string,
    text: string,
    attachedItem?: { id: string; title: string },
    attachedJob?: { id: string; title: string }
  ): ChatMessage {
    const isLive = this.getAppMode() === 'live';
    const msgsKey = isLive ? STORAGE_KEYS.LIVE_MESSAGES : STORAGE_KEYS.MESSAGES;
    const convsKey = isLive ? STORAGE_KEYS.LIVE_CONVERSATIONS : STORAGE_KEYS.CONVERSATIONS;
    const user = this.getCurrentUser();
    const allMsgsMap: { [id: string]: ChatMessage[] } = (() => {
      try {
        const raw = localStorage.getItem(msgsKey);
        if (raw) return JSON.parse(raw);
      } catch {}
      return isLive ? {} : { ...(demoData()?.INITIAL_MESSAGES ?? {}) };
    })();

    const list = allMsgsMap[conversationId] || [];
    const sender = this.getUserById(senderId) || user;
    const newMsg: ChatMessage = {
      id: `msg_${Date.now()}`,
      conversationId,
      senderId,
      senderName: sender.name,
      senderAvatar: sender.avatar,
      text,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isRead: true,
      attachedItemId: attachedItem?.id,
      attachedItemTitle: attachedItem?.title,
      attachedJobId: attachedJob?.id,
      attachedJobTitle: attachedJob?.title,
    };
    list.push(newMsg);
    allMsgsMap[conversationId] = list;
    localStorage.setItem(msgsKey, JSON.stringify(allMsgsMap));

    const convs = this.getConversations();
    const conv = convs.find((c) => c.id === conversationId);
    if (conv) {
      conv.lastMessage = text;
      conv.lastMessageTime = 'Just now';
      conv.unreadCount = 0;
      localStorage.setItem(convsKey, JSON.stringify(convs));
    }

    notifyStoreChange();
    return newMsg;
  },

  editMessage(conversationId: string, messageId: string, text: string): void {
    const key = this.getAppMode() === 'live' ? STORAGE_KEYS.LIVE_MESSAGES : STORAGE_KEYS.MESSAGES;
    try {
      const map = JSON.parse(localStorage.getItem(key) || '{}');
      const list: ChatMessage[] = map[conversationId] || [];
      const m = list.find((x) => x.id === messageId);
      if (m && !m.deletedAt) { m.text = text; m.editedAt = new Date().toISOString(); }
      map[conversationId] = list;
      localStorage.setItem(key, JSON.stringify(map));
    } catch {}
    notifyStoreChange();
  },

  deleteMessage(conversationId: string, messageId: string): void {
    const key = this.getAppMode() === 'live' ? STORAGE_KEYS.LIVE_MESSAGES : STORAGE_KEYS.MESSAGES;
    try {
      const map = JSON.parse(localStorage.getItem(key) || '{}');
      const list: ChatMessage[] = map[conversationId] || [];
      const m = list.find((x) => x.id === messageId);
      if (m) { m.text = 'This message was deleted'; m.deletedAt = new Date().toISOString(); }
      map[conversationId] = list;
      localStorage.setItem(key, JSON.stringify(map));
    } catch {}
    notifyStoreChange();
  },

  deleteConversation(conversationId: string): void {
    const convsKey = this.getAppMode() === 'live' ? STORAGE_KEYS.LIVE_CONVERSATIONS : STORAGE_KEYS.CONVERSATIONS;
    const msgsKey = this.getAppMode() === 'live' ? STORAGE_KEYS.LIVE_MESSAGES : STORAGE_KEYS.MESSAGES;
    localStorage.setItem(convsKey, JSON.stringify(this.getConversations().filter((c) => c.id !== conversationId)));
    try {
      const map = JSON.parse(localStorage.getItem(msgsKey) || '{}');
      delete map[conversationId];
      localStorage.setItem(msgsKey, JSON.stringify(map));
    } catch {}
    notifyStoreChange();
  },

  rekeyConversation(oldId: string, newId: string): void {
    if (oldId === newId) return;
    const convsKey = this.getAppMode() === 'live' ? STORAGE_KEYS.LIVE_CONVERSATIONS : STORAGE_KEYS.CONVERSATIONS;
    const msgsKey = this.getAppMode() === 'live' ? STORAGE_KEYS.LIVE_MESSAGES : STORAGE_KEYS.MESSAGES;
    const convs = this.getConversations().filter((c) => c.id !== newId);
    const conv = convs.find((c) => c.id === oldId);
    if (conv) conv.id = newId;
    localStorage.setItem(convsKey, JSON.stringify(convs));
    try {
      const map = JSON.parse(localStorage.getItem(msgsKey) || '{}');
      if (map[oldId]) { map[newId] = map[oldId].map((m: ChatMessage) => ({ ...m, conversationId: newId })); delete map[oldId]; }
      localStorage.setItem(msgsKey, JSON.stringify(map));
    } catch {}
    notifyStoreChange();
  },

  startOrOpenConversationWithUser(targetUser: UserProfile, context?: { tag: string; type: 'general' | 'job' | 'marketplace' }): string {
    const currentUser = this.getCurrentUser();
    const convs = this.getConversations();

    const existing = convs.find(
      (c) =>
        c.participantIds.includes(currentUser.id) &&
        c.participantIds.includes(targetUser.id) &&
        (!context || c.contextTag === context.tag)
    );

    if (existing) return existing.id;

    const convId = `conv_${Date.now()}`;
    const newConv: Conversation = {
      id: convId,
      participantIds: [currentUser.id, targetUser.id],
      participantNames: {
        [currentUser.id]: currentUser.name,
        [targetUser.id]: targetUser.name,
      },
      participantAvatars: {
        [currentUser.id]: currentUser.avatar,
        [targetUser.id]: targetUser.avatar,
      },
      participantTrades: {
        [currentUser.id]: currentUser.trade,
        [targetUser.id]: targetUser.trade,
      },
      lastMessage: context ? `Inquiry regarding: ${context.tag}` : 'Direct Trade Connection',
      lastMessageTime: 'Just now',
      unreadCount: 0,
      contextTag: context?.tag,
      contextType: context?.type || 'general',
    };
    convs.unshift(newConv);
    const convsKey = this.getAppMode() === 'live' ? STORAGE_KEYS.LIVE_CONVERSATIONS : STORAGE_KEYS.CONVERSATIONS;
    localStorage.setItem(convsKey, JSON.stringify(convs));

    // Opening a conversation sends nothing: the first message is the
    // user's own words, typed and sent by them.
    return convId;
  },

  startOrOpenConversationForJob(job: JobListing): string {
    const user = this.getCurrentUser();
    const employer = this.getUserById(job.employerId) || {
      id: job.employerId,
      name: job.employerName,
      avatar: job.employerAvatar,
      trade: job.employerTrade,
    };

    const convId = this.startOrOpenConversationWithUser(employer as any, {
      tag: job.title,
      type: 'job',
    });

    this.applyForJob(job.id);
    return convId;
  },

  startOrOpenConversationWithSeller(item: MarketplaceItem): string {
    const user = this.getCurrentUser();
    const seller = this.getUserById(item.sellerId) || {
      id: item.sellerId,
      name: item.sellerName,
      avatar: item.sellerAvatar,
      trade: item.sellerTrade,
    };

    const convId = this.startOrOpenConversationWithUser(seller as any, {
      tag: item.title,
      type: 'marketplace',
    });

    return convId;
  },

  startGroupConversation(group: CustomUserGroup): string {
    const user = this.getCurrentUser();
    const convs = this.getConversations();

    const existing = convs.find((c) => c.groupId === group.id);
    if (existing) return existing.id;

    const convId = `conv_grp_${Date.now()}`;
    const allMembers = [user.id, ...group.memberUserIds];
    const names: { [id: string]: string } = { [user.id]: user.name };
    const avatars: { [id: string]: string } = { [user.id]: user.avatar };
    const trades: { [id: string]: any } = { [user.id]: user.trade };

    group.memberUserIds.forEach((uid) => {
      const u = this.getUserById(uid);
      if (u) {
        names[u.id] = u.name;
        avatars[u.id] = u.avatar;
        trades[u.id] = u.trade;
      }
    });

    const newConv: Conversation = {
      id: convId,
      groupId: group.id,
      participantIds: allMembers,
      participantNames: names,
      participantAvatars: avatars,
      participantTrades: trades,
      lastMessage: `Group chat created for ${group.name}`,
      lastMessageTime: 'Just now',
      unreadCount: 0,
      contextTag: group.name,
      contextType: 'group',
    };
    convs.unshift(newConv);
    const convsKey = this.getAppMode() === 'live' ? STORAGE_KEYS.LIVE_CONVERSATIONS : STORAGE_KEYS.CONVERSATIONS;
    localStorage.setItem(convsKey, JSON.stringify(convs));

    return convId;
  },

  getTotalUnreadMessages(): number {
    const convs = this.getConversations();
    return convs.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
  },

  upgradeSubscription(tier: 'apprentice_sponsor' | 'master_contractor'): void {
    const user = this.getCurrentUser();
    user.premiumTier = tier;
    this.updateCurrentUser(user);
  },

  saveLocationPrefs(prefs: { location: GeoLocation; isAuto: boolean; source: string }): void {
    localStorage.setItem(STORAGE_KEYS.LOCATION_PREFS, JSON.stringify(prefs));
  },

  getLocationPrefs(): { location: GeoLocation; isAuto: boolean; source: string } | null {
    const raw = localStorage.getItem(STORAGE_KEYS.LOCATION_PREFS);
    if (!raw) return null;
    try {
      const prefs = JSON.parse(raw);
      if (prefs?.location) prefs.location = healLocation(prefs.location);
      return prefs;
    } catch {
      return null;
    }
  },

  resetToDefaultSeed(): void {
    const seed = demoData();
    if (!seed) return; // live builds have no seed data to reset to
    localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(seed.INITIAL_CURRENT_USER));
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(seed.INITIAL_USERS));
    localStorage.setItem(STORAGE_KEYS.POSTS, JSON.stringify(seed.INITIAL_POSTS));
    localStorage.setItem(STORAGE_KEYS.COMMENTS, JSON.stringify(seed.INITIAL_COMMENTS));
    localStorage.setItem(STORAGE_KEYS.MARKETPLACE, JSON.stringify(seed.INITIAL_MARKETPLACE));
    localStorage.setItem(STORAGE_KEYS.STOLEN_ALERTS, JSON.stringify(seed.INITIAL_STOLEN_ALERTS));
    localStorage.setItem(STORAGE_KEYS.CONVERSATIONS, JSON.stringify(seed.INITIAL_CONVERSATIONS));
    localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(seed.INITIAL_MESSAGES));
    localStorage.setItem(STORAGE_KEYS.JOBS, JSON.stringify(seed.INITIAL_JOBS));
    localStorage.setItem(STORAGE_KEYS.CUSTOM_GROUPS, JSON.stringify(seed.INITIAL_CUSTOM_GROUPS));
    localStorage.setItem('crafted_last_sync_timestamp', 'Just now (Fresh Seed)');
    notifyStoreChange();
  },

  // --- Local-First & Offline Caching Resilience ---
  isOnline(): boolean {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  },

  getLastSyncTimestamp(): string {
    const raw = localStorage.getItem('crafted_last_sync_timestamp');
    return raw || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  },

  updateSyncTimestamp(): void {
    const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' (' + new Date().toLocaleDateString() + ')';
    localStorage.setItem('crafted_last_sync_timestamp', ts);
  },

  getCachedPostsWithStatus(): { posts: Post[]; isOffline: boolean; lastSynced: string } {
    const posts = this.getPosts();
    const isOffline = !this.isOnline();
    const lastSynced = this.getLastSyncTimestamp();
    try {
      localStorage.setItem('crafted_offline_posts_backup', JSON.stringify(posts));
    } catch (e) {
      console.error(e);
    }
    return { posts, isOffline, lastSynced };
  },

  getCachedMarketplaceWithStatus(): { items: MarketplaceItem[]; isOffline: boolean; lastSynced: string } {
    const items = this.getMarketplaceItems();
    const isOffline = !this.isOnline();
    const lastSynced = this.getLastSyncTimestamp();
    try {
      localStorage.setItem('crafted_offline_marketplace_backup', JSON.stringify(items));
    } catch (e) {
      console.error(e);
    }
    return { items, isOffline, lastSynced };
  },

  setLiveCache(posts?: Post[], jobs?: JobListing[], items?: MarketplaceItem[]): void {
    // Cache only the first page — later pages are fetched on demand.
    if (posts) localStorage.setItem(STORAGE_KEYS.LIVE_POSTS, JSON.stringify(posts.slice(0, DEFAULT_PAGE_SIZE)));
    if (jobs) localStorage.setItem(STORAGE_KEYS.LIVE_JOBS, JSON.stringify(jobs.slice(0, DEFAULT_PAGE_SIZE)));
    if (items) localStorage.setItem(STORAGE_KEYS.LIVE_MARKETPLACE, JSON.stringify(items.slice(0, DEFAULT_PAGE_SIZE)));
    notifyStoreChange();
  },

  async syncWithSupabase(): Promise<{ success: boolean; syncedAt: string; message: string }> {
    const { supabaseService } = await import('./supabaseService');
    return supabaseService.syncAllWithSupabase();
  },

  advanceApprenticePhase(userId: string, nextPhase: number): UserProfile {
    const user = this.getCurrentUser();
    const updated: UserProfile = {
      ...user,
      apprenticePhase: Math.min(7, Math.max(1, nextPhase)),
    };
    this.updateCurrentUser(updated);
    notifyStoreChange();
    return updated;
  },

  subscribe(listener: () => void): () => void {
    return subscribeToStore(listener);
  },
};
