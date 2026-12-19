import React, { useState, useEffect, useCallback } from 'react';
import {
  Flame,
  Clock,
  ShieldCheck,
  MessageCircle,
  Bookmark,
  Send,
  User,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  ExternalLink,
  Sparkles,
  LogOut,
  Users,
  RefreshCw,
  Trash2,
  HelpCircle,
  ArrowLeft,
} from 'lucide-react';
import { supabase } from './supabaseClient';

const PLATFORMS = ['All', 'X', 'FB', 'IG', 'TikTok', 'YouTube', 'Others'];
const POST_PLATFORMS = ['X', 'FB', 'IG', 'TikTok', 'YouTube', 'Others'];
const URL_REGEX = /(https?:\/\/|www\.|[a-zA-Z0-9-]+\.(com|net|org|io|co|me|ly|gg|ng|xyz|app|link|tv|to)\b)/i;

// Timing & Character Rules
const POST_MAX_AGE_MS = 20 * 60 * 60 * 1000; // Old posts clear from feed after 20 hours
const POST_COOLDOWN_MS = 8 * 60 * 60 * 1000; // Users can make a new post every 8 hours
const ENGAGEMENT_COOLDOWN_MS = 5 * 60 * 1000; // 5-minute cooldown between engagements on others' posts
const ENGAGEMENT_WINDOW_MS = 20 * 60 * 60 * 1000; // 20-hour rolling window for outbound engagements
const MAX_ENGAGEMENTS_20H = 20; // Max 20 outbound WhatsApp clicks in 20 hours
const POST_MAX_CHARS = 100; // Max post length
const COMMENT_MAX_CHARS = 50; // Max quick note length

const FAQ_ITEMS = [
  {
    q: 'How does PulseDrop work?',
    a: 'You drop a short text-only promo (no links) describing what you do or what you want to connect on. Other users tap WhatsApp on your card to message you directly and exchange handles or links safely off-feed.',
  },
  {
    q: 'Why can I only click 20 posts in 20 hours?',
    a: 'Messaging too many new numbers on WhatsApp in a short time can trigger temporary spam blocks. Capping outbound clicks at 20 per 20 hours (with a 5-minute break between clicks) protects your WhatsApp account. Receiving messages from others on your own post is completely unlimited.',
  },
  {
    q: 'Why are links/URLs blocked in posts and quick notes?',
    a: 'Keeping the feed link-free stops spam bots and protects accounts from automated link penalties. Share your social handle or link inside WhatsApp instead.',
  },
  {
    q: 'How long does my post stay live?',
    a: 'Every post stays live on the feed for 20 hours, ordered newest-first. After 20 hours it automatically clears out to keep the feed fresh.',
  },
  {
    q: 'How does the 8-hour post cooldown and deleting work?',
    a: 'You can drop 1 new promo every 8 hours. If you already got enough clicks or want to change your promo, go to the Post tab and tap the trash icon to delete your active post—your 8-hour timer resets immediately.',
  },
  {
    q: 'What is the Trust Score?',
    a: 'Whenever someone clicks WhatsApp on your post, it saves in their Saved tab. After you follow back or complete the exchange, they tap "Confirm Follow-Back" to boost your Trust Score percentage.',
  },
  {
    q: 'Are Quick Notes limited by the 5-minute cooldown?',
    a: 'No. Quick notes (up to 50 characters, no URLs) are unrestricted so you can freely drop a quick note like "Done! Check WhatsApp" at any time.',
  },
  {
    q: 'What is the "Others" category for?',
    a: 'Use "Others" for promos outside X, Facebook, Instagram, TikTok, or YouTube—such as communities, WhatsApp channels, newsletters, or general collaborations.',
  },
];

function formatDuration(ms) {
  if (ms <= 0) return '0s';
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function generateReferralCode(username) {
  const clean = (username || 'PULSE').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${clean}-${rand}`;
}

export default function App() {
  // Auth & Profile State
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Auth Form State
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // App Navigation & UI State
  const [activeTab, setActiveTab] = useState('feed'); // 'feed' | 'post' | 'saved' | 'profile' | 'faq'
  const [platformFilter, setPlatformFilter] = useState('All');
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState(null);

  // Data State
  const [posts, setPosts] = useState([]);
  const [commentsByPost, setCommentsByPost] = useState({});
  const [interactions, setInteractions] = useState([]);
  const [bookmarkedIds, setBookmarkedIds] = useState(new Set());
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [lastEngagementAt, setLastEngagementAt] = useState(0);
  const [deletingPostId, setDeletingPostId] = useState(null);

  // New Post Form State
  const [postPlatform, setPostPlatform] = useState('X');
  const [postContent, setPostContent] = useState('');
  const [posting, setPosting] = useState(false);

  // Comment Input State
  const [openComments, setOpenComments] = useState({});
  const [commentInputs, setCommentInputs] = useState({});

  // Profile Vault Edit State
  const [whatsappInput, setWhatsappInput] = useState('');
  const [promoMsgInput, setPromoMsgInput] = useState('');
  const [savingVault, setSavingVault] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const showToast = (message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  };

  // Live 1-second ticker for all countdowns & 20h feed expiration
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  // Capture ?ref=CODE from URL (and persist across OAuth redirects)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref) {
      const cleanRef = ref.trim().toUpperCase();
      localStorage.setItem('pulsedrop_ref', cleanRef);
      setInviteCodeInput(cleanRef);
      setAuthMode('signup');
    } else {
      const savedRef = localStorage.getItem('pulsedrop_ref');
      if (savedRef) setInviteCodeInput(savedRef);
    }
  }, []);

  // Listen to Supabase Auth state
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
      setSession(currentSession);
      if (!currentSession) setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      if (!newSession) {
        setProfile(null);
        setAuthLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // Load current user's profile (and auto-create for first-time Google OAuth users)
  const loadProfile = useCallback(async (userId) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.error('Profile load error:', error);
    }

    if (data) {
      setProfile(data);
      setWhatsappInput(data.whatsapp_number || '');
      setPromoMsgInput(data.promo_message || '');
      setAuthLoading(false);
      return;
    }

    const { data: userData } = await supabase.auth.getUser();
    const authUser = userData?.user;
    const meta = authUser?.user_metadata || {};
    const emailPrefix = (authUser?.email || 'pulse_user').split('@')[0];
    const baseHandle =
      (meta.preferred_username || meta.full_name || meta.name || emailPrefix)
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 14) || 'pulse_user';
    const uniqueUsername = `${baseHandle}_${Math.floor(100 + Math.random() * 900)}`;
    const friendlyName = (meta.full_name || meta.name || emailPrefix).slice(0, 30);

    const savedRef = (inviteCodeInput || localStorage.getItem('pulsedrop_ref') || '').trim().toUpperCase();
    let referrerId = null;
    if (savedRef) {
      const { data: refProfile } = await supabase
        .from('profiles')
        .select('id')
        .eq('referral_code', savedRef)
        .maybeSingle();
      if (refProfile) referrerId = refProfile.id;
    }

    const { data: createdProfile, error: insertError } = await supabase
      .from('profiles')
      .insert({
        id: userId,
        username: uniqueUsername,
        display_name: friendlyName,
        referral_code: generateReferralCode(uniqueUsername),
        referred_by: referrerId,
      })
      .select('*')
      .single();

    if (insertError) {
      console.error('Auto-profile creation error:', insertError);
      setAuthError(insertError.message);
    } else if (createdProfile) {
      localStorage.removeItem('pulsedrop_ref');
      setProfile(createdProfile);
      setWhatsappInput(createdProfile.whatsapp_number || '');
      setPromoMsgInput(createdProfile.promo_message || '');
      setActiveTab('profile');
      showToast('Welcome to PulseDrop! Add your WhatsApp Vault in Profile first.', 'success');
    }

    setAuthLoading(false);
  }, [inviteCodeInput]);

  // Load Feed (only posts within the last 20 hours, newest first), Comments, Interactions & Bookmarks
  const loadAllData = useCallback(async (userId) => {
    setLoadingFeed(true);
    try {
      const cutoffIso = new Date(Date.now() - POST_MAX_AGE_MS).toISOString();

      const [postsRes, commentsRes, interactionsRes, bookmarksRes] = await Promise.all([
        supabase
          .from('posts')
          .select(`
            *,
            author:profiles!posts_author_id_fkey (
              id,
              username,
              display_name,
              verified_returns,
              total_exchanges
            )
          `)
          .gt('created_at', cutoffIso)
          .order('created_at', { ascending: false })
          .limit(60),
        supabase
          .from('comments')
          .select(`
            *,
            author:profiles!comments_author_id_fkey (username)
          `)
          .order('created_at', { ascending: true }),
        supabase
          .from('interactions')
          .select('*')
          .or(`clicker_id.eq.${userId},author_id.eq.${userId}`),
        supabase
          .from('bookmarks')
          .select('post_id')
          .eq('user_id', userId),
      ]);

      setPosts(postsRes.data || []);

      let latestEngageTs = Number(localStorage.getItem(`pulsedrop_last_engage_${userId}`) || 0);

      if (commentsRes.data) {
        const grouped = {};
        for (const c of commentsRes.data) {
          if (!grouped[c.post_id]) grouped[c.post_id] = [];
          grouped[c.post_id].push(c);
        }
        setCommentsByPost(grouped);
      }

      if (interactionsRes.data) {
        setInteractions(interactionsRes.data);
        for (const item of interactionsRes.data) {
          if (item.clicker_id === userId && item.author_id !== userId && item.created_at) {
            const ts = new Date(item.created_at).getTime();
            if (ts > latestEngageTs) latestEngageTs = ts;
          }
        }
      }

      setLastEngagementAt(latestEngageTs);

      if (bookmarksRes.data) {
        setBookmarkedIds(new Set(bookmarksRes.data.map((b) => b.post_id)));
      }
    } finally {
      setLoadingFeed(false);
    }
  }, []);

  useEffect(() => {
    if (session?.user?.id) {
      loadProfile(session.user.id);
      loadAllData(session.user.id);
    }
  }, [session, loadProfile, loadAllData]);

  // Handle Login / Sign Up
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);

    try {
      if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      } else {
        const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (cleanUser.length < 3) {
          throw new Error('Username must be at least 3 characters (letters, numbers, underscore).');
        }
        if (!displayName.trim()) {
          throw new Error('Please enter a display name.');
        }

        let referrerId = null;
        if (inviteCodeInput.trim()) {
          const { data: refProfile } = await supabase
            .from('profiles')
            .select('id')
            .eq('referral_code', inviteCodeInput.trim().toUpperCase())
            .maybeSingle();
          if (refProfile) {
            referrerId = refProfile.id;
          }
        }

        const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (signUpError) throw signUpError;

        const newUser = signUpData.user;
        if (!newUser) {
          throw new Error('Signup succeeded, but no active session returned. Ensure Email Confirmation is OFF in Supabase.');
        }

        const { error: profileError } = await supabase.from('profiles').insert({
          id: newUser.id,
          username: cleanUser,
          display_name: displayName.trim(),
          referral_code: generateReferralCode(cleanUser),
          referred_by: referrerId,
        });
        if (profileError) throw profileError;

        localStorage.removeItem('pulsedrop_ref');
        await loadProfile(newUser.id);
        await loadAllData(newUser.id);
        showToast('Welcome to PulseDrop! Set your WhatsApp Vault in Profile first.', 'success');
        setActiveTab('profile');
      }
    } catch (err) {
      setAuthError(err.message || 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  // Handle Google OAuth Sign-In
  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) throw error;
    } catch (err) {
      setAuthError(err.message || 'Google sign-in failed.');
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
  };

  // Save WhatsApp Vault
  const handleSaveVault = async (e) => {
    e.preventDefault();
    if (!profile) return;

    const digitsOnly = whatsappInput.replace(/[^\d]/g, '');
    if (digitsOnly.length < 8) {
      showToast('Enter a valid WhatsApp number with country code (e.g. 2348012345678).', 'error');
      return;
    }

    setSavingVault(true);
    const { error } = await supabase
      .from('profiles')
      .update({
        whatsapp_number: digitsOnly,
        promo_message: promoMsgInput.trim(),
      })
      .eq('id', profile.id);

    setSavingVault(false);
    if (error) {
      showToast(error.message, 'error');
    } else {
      await loadProfile(profile.id);
      showToast('WhatsApp Vault saved! You are ready to drop promos.', 'success');
    }
  };

  // Publish a 100-char Promo Post (1 every 8 hours)
  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!profile) return;

    if (!profile.whatsapp_number) {
      showToast('Add your WhatsApp number in Profile Vault before posting.', 'error');
      setActiveTab('profile');
      return;
    }

    const trimmed = postContent.trim();
    if (!trimmed || trimmed.length > POST_MAX_CHARS) {
      showToast(`Post must be between 1 and ${POST_MAX_CHARS} characters.`, 'error');
      return;
    }

    if (URL_REGEX.test(trimmed)) {
      showToast('Links/URLs are blocked on PulseDrop to protect social accounts.', 'error');
      return;
    }

    if (profile.last_post_at) {
      const unlockTime = new Date(profile.last_post_at).getTime() + POST_COOLDOWN_MS;
      if (unlockTime > now) {
        showToast(`8h post cooldown active. Next post in ${formatDuration(unlockTime - now)}.`, 'error');
        return;
      }
    }

    setPosting(true);
    try {
      const { error: postErr } = await supabase.from('posts').insert({
        author_id: profile.id,
        platform: postPlatform,
        content: trimmed,
      });
      if (postErr) throw postErr;

      const { error: profErr } = await supabase
        .from('profiles')
        .update({ last_post_at: new Date().toISOString() })
        .eq('id', profile.id);
      if (profErr) throw profErr;

      setPostContent('');
      await Promise.all([loadProfile(profile.id), loadAllData(profile.id)]);
      setActiveTab('feed');
      showToast('Promo dropped live to the feed (active for 20h)!', 'success');
    } catch (err) {
      showToast(err.message || 'Could not publish post.', 'error');
    } finally {
      setPosting(false);
    }
  };

  // Delete Own Post & reset 8h cooldown to the previous remaining post (or null)
  const handleDeletePost = async (postId) => {
    if (!profile) return;
    const confirmed = window.confirm('Delete this post permanently? This cannot be undone.');
    if (!confirmed) return;

    setDeletingPostId(postId);
    try {
      const { error } = await supabase
        .from('posts')
        .delete()
        .eq('id', postId)
        .eq('author_id', profile.id);

      if (error) throw error;

      const remainingPosts = posts.filter((p) => p.id !== postId);
      const myRemainingPosts = remainingPosts
        .filter((p) => p.author_id === profile.id)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      const nextLastPostAt = myRemainingPosts[0]?.created_at || null;

      const { error: profileErr } = await supabase
        .from('profiles')
        .update({ last_post_at: nextLastPostAt })
        .eq('id', profile.id);

      if (profileErr) throw profileErr;

      setPosts(remainingPosts);
      setProfile((prev) => (prev ? { ...prev, last_post_at: nextLastPostAt } : prev));
      showToast('Post deleted — you can drop a new promo anytime!', 'success');
    } catch (err) {
      showToast(err.message || 'Could not delete post.', 'error');
    } finally {
      setDeletingPostId(null);
    }
  };

  // Record engagement timestamp to enforce 5-minute cooldown between engagements on other posts
  const recordEngagementTimestamp = (userId) => {
    const ts = Date.now();
    setLastEngagementAt(ts);
    localStorage.setItem(`pulsedrop_last_engage_${userId}`, String(ts));
  };

  // Open WhatsApp (max 20 outbound clicks per 20 hours, 5-minute global cooldown between engagements)
  const handleWhatsAppClick = async (post) => {
    if (!profile) return;

    const recentOutboundCount = interactions.filter(
      (i) =>
        i.clicker_id === profile.id &&
        i.author_id !== profile.id &&
        i.created_at &&
        new Date(i.created_at).getTime() > now - ENGAGEMENT_WINDOW_MS
    ).length;

    if (post.author_id !== profile.id && recentOutboundCount >= MAX_ENGAGEMENTS_20H) {
      showToast(
        '20/20 engagement limit reached for the last 20 hours to protect your WhatsApp from spam blocks.',
        'error'
      );
      return;
    }

    const remainingCooldown = Math.max(0, lastEngagementAt + ENGAGEMENT_COOLDOWN_MS - now);
    if (post.author_id !== profile.id && remainingCooldown > 0) {
      showToast(
        `Engagement cooldown active. Wait ${formatDuration(remainingCooldown)} before engaging another post.`,
        'error'
      );
      return;
    }

    try {
      const { data, error } = await supabase.rpc('claim_whatsapp_click', {
        p_post_id: post.id,
      });

      if (error) throw error;

      recordEngagementTimestamp(profile.id);
      await Promise.all([loadProfile(profile.id), loadAllData(profile.id)]);

      const phone = data?.whatsapp_number;
      if (!phone) {
        showToast('User has not configured their WhatsApp number yet.', 'error');
        return;
      }

      const defaultIntro = `Hi! Found your ${post.platform} promo on PulseDrop ("${post.content}"). Let's connect!`;
      const finalMsg = data.promo_message
        ? `${defaultIntro}\n\n${data.promo_message}`
        : defaultIntro;

      const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(finalMsg)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');

      showToast('Opening WhatsApp! 5m engagement cooldown started.', 'success');
    } catch (err) {
      showToast(err.message || 'Unable to open WhatsApp right now.', 'error');
    }
  };

  // Confirm Follow-Back via Secure Server RPC
  const handleConfirmFollowBack = async (postId) => {
    if (!profile) return;
    try {
      const { error } = await supabase.rpc('confirm_follow_back', {
        p_post_id: postId,
      });
      if (error) throw error;

      await Promise.all([loadProfile(profile.id), loadAllData(profile.id)]);
      showToast('Follow-back verified! Author Trust Score boosted.', 'success');
    } catch (err) {
      showToast(err.message || 'Could not verify follow-back.', 'error');
    }
  };

  // Toggle Bookmark
  const handleToggleBookmark = async (postId) => {
    if (!profile) return;
    const isSaved = bookmarkedIds.has(postId);

    if (isSaved) {
      await supabase
        .from('bookmarks')
        .delete()
        .eq('user_id', profile.id)
        .eq('post_id', postId);
    } else {
      await supabase.from('bookmarks').insert({
        user_id: profile.id,
        post_id: postId,
      });
    }
    await loadAllData(profile.id);
  };

  // Add 50-char Link-Free Quick Note (unrestricted)
  const handleAddComment = async (post) => {
    if (!profile) return;

    const text = (commentInputs[post.id] || '').trim();
    if (!text || text.length > COMMENT_MAX_CHARS) {
      showToast(`Quick notes must be 1–${COMMENT_MAX_CHARS} characters.`, 'error');
      return;
    }
    if (URL_REGEX.test(text)) {
      showToast('No URLs allowed in quick notes.', 'error');
      return;
    }

    const { error } = await supabase.from('comments').insert({
      post_id: post.id,
      author_id: profile.id,
      content: text,
    });

    if (error) {
      showToast(error.message, 'error');
    } else {
      setCommentInputs((prev) => ({ ...prev, [post.id]: '' }));
      await loadAllData(profile.id);
    }
  };

  // Helper: Trust Score %
  const getTrustScore = (userObj) => {
    if (!userObj || !userObj.total_exchanges) return 100;
    return Math.round((userObj.verified_returns / userObj.total_exchanges) * 100);
  };

  // Loading Screen
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-300">
        <div className="flex items-center gap-2 text-sm font-medium">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
          Loading PulseDrop...
        </div>
      </div>
    );
  }

  // Auth Screen (Login / Sign Up)
  if (!session || !profile) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center px-4 py-8">
        <div className="max-w-md w-full mx-auto bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center gap-2.5 mb-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Flame className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">PulseDrop</h1>
              <p className="text-xs text-slate-400">Organic Follow-for-Follow • Zero Link Bans</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 my-5">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition ${
                authMode === 'login'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setAuthError('');
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition ${
                authMode === 'signup'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          {authError && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            {authMode === 'signup' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Username (unique handle)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    placeholder="e.g. majeed_builds"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    placeholder="e.g. Majeed"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Email</label>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                placeholder="At least 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            {authMode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Invite Code <span className="text-slate-500">(optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. TUNDE-4821"
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm uppercase focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-sm transition mt-2"
            >
              {authBusy
                ? 'Please wait...'
                : authMode === 'login'
                ? 'Enter PulseDrop'
                : 'Join PulseDrop Free'}
            </button>

            <div className="relative my-4">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-800" />
              </div>
              <div className="relative flex justify-center text-[11px] uppercase">
                <span className="bg-slate-900 px-2 text-slate-500">or</span>
              </div>
            </div>

            <button
              type="button"
              disabled={authBusy}
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 disabled:opacity-50 text-white font-semibold text-sm transition flex items-center justify-center gap-2"
            >
              <span>Continue with Google</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // 8-hour post lock
  const myNextPostAt = profile.last_post_at
    ? new Date(profile.last_post_at).getTime() + POST_COOLDOWN_MS
    : 0;
  const postLockRemainingMs = Math.max(0, myNextPostAt - now);

  // 5-minute global engagement cooldown between engaging on other users' posts
  const engagementCooldownRemainingMs = Math.max(
    0,
    lastEngagementAt + ENGAGEMENT_COOLDOWN_MS - now
  );

  // 20-hour rolling outbound engagement count (protects users from WhatsApp spam blocks)
  const engagementsInLast20h = interactions.filter(
    (i) =>
      i.clicker_id === profile.id &&
      i.author_id !== profile.id &&
      i.created_at &&
      new Date(i.created_at).getTime() > now - ENGAGEMENT_WINDOW_MS
  ).length;
  const reached20hEngagementLimit = engagementsInLast20h >= MAX_ENGAGEMENTS_20H;

  // Filter posts: platform match + automatically hide posts older than 20 hours
  const activePosts = posts.filter((p) => {
    const createdAtMs = new Date(p.created_at).getTime();
    return createdAtMs + POST_MAX_AGE_MS > now;
  });

  const activePostIds = new Set(activePosts.map((p) => p.id));

  const filteredPosts = activePosts.filter(
    (p) => platformFilter === 'All' || p.platform === platformFilter
  );

  const savedPosts = activePosts.filter((p) => bookmarkedIds.has(p.id));

  // Only count pending follow-back verifications for posts that are still live (not expired)
  const pendingVerificationsCount = interactions.filter(
    (i) => i.clicker_id === profile.id && i.status === 'pending' && activePostIds.has(i.post_id)
  ).length;

  const inviteUrl = `${window.location.origin}/?ref=${profile.referral_code}`;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-md border-b border-slate-800/80">
        <div className="max-w-lg mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Flame className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <span className="font-bold text-base tracking-tight text-white">PulseDrop</span>
              <p className="text-[11px] text-slate-400">@{profile.username}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 flex items-center gap-1.5 text-xs">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span className="font-semibold text-emerald-300">{getTrustScore(profile)}%</span>
            </div>
            <button
              onClick={() => setActiveTab(activeTab === 'faq' ? 'feed' : 'faq')}
              title="FAQ / Help"
              aria-label="FAQ"
              className={`p-2 rounded-lg border transition ${
                activeTab === 'faq'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            <button
              onClick={() => loadAllData(profile.id)}
              title="Refresh Feed"
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
            >
              <RefreshCw className={`w-4 h-4 ${loadingFeed ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md">
          <div
            className={`px-4 py-3 rounded-xl border shadow-2xl text-xs font-medium flex items-center gap-2 ${
              toast.type === 'error'
                ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
                : 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="max-w-lg mx-auto px-4 pt-4">
        {/* TAB 1: LIVE FEED */}
        {activeTab === 'feed' && (
          <div>
            {/* 20-Engagement / 20h Limit Banner */}
            {reached20hEngagementLimit && (
              <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between text-xs text-rose-200">
                <span className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  20/20 clicks reached (20h WhatsApp safety limit)
                </span>
              </div>
            )}

            {/* 5-Minute Engagement Cooldown Banner */}
            {engagementCooldownRemainingMs > 0 && !reached20hEngagementLimit && (
              <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs text-amber-200">
                <span className="flex items-center gap-1.5 font-medium">
                  <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  Engagement cooldown ({engagementsInLast20h}/{MAX_ENGAGEMENTS_20H} in 20h)
                </span>
                <span className="font-mono font-bold text-amber-300">
                  {formatDuration(engagementCooldownRemainingMs)}
                </span>
              </div>
            )}

            {/* Platform Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-3 no-scrollbar">
              {PLATFORMS.map((plat) => (
                <button
                  key={plat}
                  onClick={() => setPlatformFilter(plat)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                    platformFilter === plat
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
                  }`}
                >
                  {plat}
                </button>
              ))}
            </div>

            {/* Feed Cards */}
            {filteredPosts.length === 0 ? (
              <div className="text-center py-14 bg-slate-900/50 border border-slate-800/80 rounded-2xl px-4">
                <Sparkles className="w-8 h-8 text-emerald-400 mx-auto mb-2 opacity-80" />
                <p className="text-sm font-semibold text-white">No active promos in this filter</p>
                <p className="text-xs text-slate-400 mt-1">
                  Posts stay live for 20 hours. Be the first to drop a {POST_MAX_CHARS}-character promo in Post!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPosts.map((post) => {
                  const author = post.author || {};
                  const isOwnPost = post.author_id === profile.id;
                  const expiresInMs = Math.max(
                    0,
                    new Date(post.created_at).getTime() + POST_MAX_AGE_MS - now
                  );
                  const myInteraction = interactions.find(
                    (i) => i.post_id === post.id && i.clicker_id === profile.id
                  );
                  const isSaved = bookmarkedIds.has(post.id);
                  const postComments = commentsByPost[post.id] || [];
                  const totalClicks = post.batch_clicks || 0;

                  return (
                    <div
                      key={post.id}
                      className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3"
                    >
                      {/* Author Row */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-xs font-bold text-emerald-400">
                            {(author.display_name || 'U')[0].toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-white">
                                {author.display_name || 'Creator'}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                @{author.username}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-400">
                              <span className="text-emerald-400 font-medium">
                                {getTrustScore(author)}% Trust
                              </span>
                              <span>•</span>
                              <span>Expires in {formatDuration(expiresInMs)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-bold text-slate-200">
                            {post.platform}
                          </span>
                          <button
                            onClick={() => handleToggleBookmark(post.id)}
                            className={`p-1.5 rounded-lg border transition ${
                              isSaved
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* 100-Char Text-Only Promo */}
                      <p className="text-sm font-semibold text-white tracking-tight bg-slate-950/70 border border-slate-800/80 rounded-xl px-3.5 py-3 break-words">
                        {post.content}
                      </p>

                      {/* Clicks Count & WhatsApp Action */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="text-xs text-slate-400">
                          <strong className="text-emerald-400">{totalClicks}</strong>{' '}
                          {totalClicks === 1 ? 'click' : 'clicks'}
                        </div>

                        {isOwnPost ? (
                          <span className="px-3 py-2 rounded-xl bg-slate-800/80 text-slate-400 text-xs font-semibold">
                            Your Active Promo
                          </span>
                        ) : myInteraction ? (
                          <span className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
                            {myInteraction.status === 'verified' ? 'Verified ✓' : 'Clicked (Check Saved)'}
                          </span>
                        ) : reached20hEngagementLimit ? (
                          <button
                            disabled
                            className="px-3 py-2 rounded-xl bg-slate-800 text-rose-300 text-xs font-semibold flex items-center gap-1.5 cursor-not-allowed"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            20/20 Limit Reached
                          </button>
                        ) : engagementCooldownRemainingMs > 0 ? (
                          <button
                            disabled
                            className="px-3 py-2 rounded-xl bg-slate-800 text-amber-300 text-xs font-semibold flex items-center gap-1.5 cursor-not-allowed"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            Wait {formatDuration(engagementCooldownRemainingMs)}
                          </button>
                        ) : (
                          <button
                            onClick={() => handleWhatsAppClick(post)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            WhatsApp
                          </button>
                        )}
                      </div>

                      {/* 50-Char Link-Free Quick Notes (Unrestricted) */}
                      <div className="pt-2 border-t border-slate-800/80">
                        <button
                          onClick={() =>
                            setOpenComments((prev) => ({
                              ...prev,
                              [post.id]: !prev[post.id],
                            }))
                          }
                          className="text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          {postComments.length} quick notes (max {COMMENT_MAX_CHARS} chars)
                        </button>

                        {openComments[post.id] && (
                          <div className="mt-2.5 space-y-2">
                            {postComments.map((c) => (
                              <div
                                key={c.id}
                                className="text-xs bg-slate-950/70 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2"
                              >
                                <span className="text-slate-200 break-words">{c.content}</span>
                                <span className="text-[10px] text-slate-500 shrink-0">
                                  @{c.author?.username}
                                </span>
                              </div>
                            ))}

                            <div className="flex gap-1.5">
                              <input
                                type="text"
                                maxLength={COMMENT_MAX_CHARS}
                                placeholder="e.g. Done! Check WhatsApp and follow back"
                                value={commentInputs[post.id] || ''}
                                onChange={(e) =>
                                  setCommentInputs((prev) => ({
                                    ...prev,
                                    [post.id]: e.target.value,
                                  }))
                                }
                                className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs focus:outline-none focus:border-emerald-500"
                              />
                              <button
                                onClick={() => handleAddComment(post)}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                              >
                                Send
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CREATE 100-CHAR PROMO */}
        {activeTab === 'post' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-white">Drop a Promo</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Text-only (max {POST_MAX_CHARS} chars, no URLs). Live in feed for 20 hours •{' '}
                <strong className="text-emerald-400">Unlimited WhatsApp clicks</strong>.
              </p>
            </div>

            {/* Active Post Card inside Post Tab (with trash icon to delete & reset 8h cooldown) */}
            {activePosts
              .filter((p) => p.author_id === profile.id)
              .map((myPost) => (
                <div
                  key={myPost.id}
                  className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-bold text-emerald-400">
                      {myPost.platform} • Active
                    </span>
                    <button
                      onClick={() => handleDeletePost(myPost.id)}
                      disabled={deletingPostId === myPost.id}
                      title="Delete post"
                      aria-label="Delete post"
                      className="p-1.5 rounded-lg border bg-slate-900 border-slate-800 text-rose-400 hover:bg-rose-950/50 transition disabled:opacity-40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-sm font-medium text-white break-words">
                    {myPost.content}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {myPost.batch_clicks || 0}{' '}
                    {(myPost.batch_clicks || 0) === 1 ? 'click' : 'clicks'} so far
                  </p>
                </div>
              ))}

            {postLockRemainingMs > 0 ? (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 space-y-1">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Lock className="w-4 h-4 text-amber-400" />
                  8-Hour Post Cooldown Active
                </div>
                <p className="text-xs text-amber-200/80">
                  You can publish 1 promo every 8 hours to keep the feed organic. Delete your
                  active post above to reset the timer, or wait{' '}
                  <strong>{formatDuration(postLockRemainingMs)}</strong>.
                </p>
              </div>
            ) : (
              <form onSubmit={handleCreatePost} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Category / Platform
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {POST_PLATFORMS.map((plat) => (
                      <button
                        type="button"
                        key={plat}
                        onClick={() => setPostPlatform(plat)}
                        className={`py-2 rounded-xl text-xs font-bold border transition ${
                          postPlatform === plat
                            ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {plat}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-300">
                      Promo Text (No Links)
                    </label>
                    <span
                      className={`text-xs font-mono ${
                        postContent.length > 90 ? 'text-amber-400' : 'text-slate-400'
                      }`}
                    >
                      {postContent.length}/{POST_MAX_CHARS}
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={POST_MAX_CHARS}
                    required
                    placeholder="e.g. Tech & AI creator — 100% genuine connect! Tap WhatsApp to chat."
                    value={postContent}
                    onChange={(e) => setPostContent(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-emerald-500"
                  />
                  {URL_REGEX.test(postContent) && (
                    <p className="text-xs text-rose-400 mt-1.5 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Links are not allowed. Share your handle/link inside WhatsApp instead!
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={posting || URL_REGEX.test(postContent) || !postContent.trim()}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold text-sm transition flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  {posting ? 'Publishing...' : 'Publish Promo Now'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* TAB 3: SAVED & FOLLOW-BACK VERIFICATION */}
        {activeTab === 'saved' && (
          <div className="space-y-3">
            <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
              <h2 className="text-sm font-bold text-white">Saved & Follow-Back Tracker</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                After exchanging links on WhatsApp, tap <strong>Confirm Follow-Back</strong> to
                credit their Trust Score.
              </p>
            </div>

            {savedPosts.length === 0 ? (
              <div className="text-center py-12 bg-slate-900/40 border border-slate-800 rounded-2xl text-xs text-slate-400">
                No active saved promos yet. Clicking any WhatsApp button automatically saves it here!
              </div>
            ) : (
              savedPosts.map((post) => {
                const interaction = interactions.find(
                  (i) => i.post_id === post.id && i.clicker_id === profile.id
                );
                return (
                  <div
                    key={post.id}
                    className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-white">
                          @{post.author?.username}
                        </span>
                        <span className="ml-2 px-2 py-0.5 rounded bg-slate-950 text-[10px] font-bold text-emerald-400">
                          {post.platform}
                        </span>
                      </div>
                      <button
                        onClick={() => handleToggleBookmark(post.id)}
                        className="text-xs text-slate-400 hover:text-rose-400"
                      >
                        Remove
                      </button>
                    </div>

                    <p className="text-sm font-medium text-slate-200 break-words">{post.content}</p>

                    {interaction?.status === 'pending' ? (
                      <button
                        onClick={() => handleConfirmFollowBack(post.id)}
                        className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Confirm Follow-Back Received
                      </button>
                    ) : interaction?.status === 'verified' ? (
                      <div className="py-2 px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold text-center">
                        Verified Exchange ✓
                      </div>
                    ) : reached20hEngagementLimit ? (
                      <button
                        disabled
                        className="w-full py-2.5 rounded-xl bg-slate-800 text-rose-300 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-not-allowed"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        20/20 Limit Reached (20h)
                      </button>
                    ) : engagementCooldownRemainingMs > 0 ? (
                      <button
                        disabled
                        className="w-full py-2.5 rounded-xl bg-slate-800 text-amber-300 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-not-allowed"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        Wait {formatDuration(engagementCooldownRemainingMs)} to Engage
                      </button>
                    ) : (
                      <button
                        onClick={() => handleWhatsAppClick(post)}
                        className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs"
                      >
                        Open WhatsApp to Exchange
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 4: PROFILE & WHATSAPP VAULT */}
        {activeTab === 'profile' && (
          <div className="space-y-4">
            {/* Invite Card */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">Invite Friends</h3>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                Share your referral link so friends can join PulseDrop and start connecting.
              </p>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  readOnly
                  value={inviteUrl}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(inviteUrl);
                    setCopiedInvite(true);
                    setTimeout(() => setCopiedInvite(false), 2000);
                    showToast('Invite link copied!', 'success');
                  }}
                  className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1"
                >
                  {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedInvite ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            {/* WhatsApp Vault Form */}
            <form
              onSubmit={handleSaveVault}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3.5"
            >
              <div>
                <h3 className="text-sm font-bold text-white">WhatsApp Vault</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Where visitors land when they tap WhatsApp on your post.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  WhatsApp Number (with Country Code, no +)
                </label>
                <input
                  type="tel"
                  required
                  placeholder="e.g. 2348012345678"
                  value={whatsappInput}
                  onChange={(e) => setWhatsappInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Auto-Fill Greeting / Social Handle
                </label>
                <textarea
                  rows={2}
                  maxLength={140}
                  placeholder="e.g. Here is my X handle: @majeed_builds — drop yours so I follow right back!"
                  value={promoMsgInput}
                  onChange={(e) => setPromoMsgInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={savingVault}
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition"
              >
                {savingVault ? 'Saving...' : 'Save WhatsApp Vault'}
              </button>
            </form>

            {/* Sign Out */}
            <button
              onClick={handleLogout}
              className="w-full py-3 rounded-2xl bg-slate-900 border border-slate-800 text-rose-400 hover:bg-rose-950/30 text-xs font-bold flex items-center justify-center gap-2 transition"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        )}

        {/* TAB 5: FAQ */}
        {activeTab === 'faq' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
              <div>
                <h2 className="text-sm font-bold text-white">Frequently Asked Questions</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Quick answers on how PulseDrop keeps your growth safe.
                </p>
              </div>
              <button
                onClick={() => setActiveTab('feed')}
                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-white flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            </div>

            {FAQ_ITEMS.map((item, idx) => (
              <div
                key={idx}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-1.5"
              >
                <h3 className="text-xs font-bold text-emerald-400">{item.q}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur-md border-t border-slate-800">
        <div className="max-w-lg mx-auto grid grid-cols-4 py-2">
          <button
            onClick={() => setActiveTab('feed')}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] font-semibold ${
              activeTab === 'feed' ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            <Flame className="w-5 h-5" />
            Feed
          </button>

          <button
            onClick={() => setActiveTab('post')}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] font-semibold ${
              activeTab === 'post' ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            <Send className="w-5 h-5" />
            Post
          </button>

          <button
            onClick={() => setActiveTab('saved')}
            className={`relative flex flex-col items-center gap-1 py-1 text-[11px] font-semibold ${
              activeTab === 'saved' ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            <Bookmark className="w-5 h-5" />
            Saved
            {pendingVerificationsCount > 0 && (
              <span className="absolute top-0.5 right-6 w-4 h-4 rounded-full bg-amber-500 text-slate-950 text-[10px] font-extrabold flex items-center justify-center">
                {pendingVerificationsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('profile')}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] font-semibold ${
              activeTab === 'profile' ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            <User className="w-5 h-5" />
            Profile
          </button>
        </div>
      </nav>
    </div>
  );
}

