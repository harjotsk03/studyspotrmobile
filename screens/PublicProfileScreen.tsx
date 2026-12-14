import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import {
  ArrowLeft,
  ChevronRight,
  EllipsisVertical,
  Flag,
  LayoutGrid,
  Lock,
  MapPin,
  ShieldBan,
  ShieldCheck,
  Star,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import ProfilePostGridTile from "../components/ProfilePostGridTile";
import ProfileStat from "../components/ProfileStat";
import ProfileTabsBar, {
  PUBLIC_ORDER,
  type PublicProfileMainTabKey,
} from "../components/ProfileTabsBar";
import SwipeTabPager from "../components/SwipeTabPager";
import { SkeletonBox } from "../components/Skeleton";
import { API_BASE_URL } from "../constants/Api";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";
import type { StudySpot } from "../context/SpotsContext";
import { useSpots } from "../context/SpotsContext";
import { useAuth } from "../context/AuthContext";
import {
  DETAIL_FRESH_MS,
  isCacheFresh,
  patchMemCache,
  readMemCache,
  writeMemCache,
} from "../utils/diskCache";
import type { RootStackParamList } from "../types/navigation";
import { getUserAvatarColor, getUserInitials } from "../utils/avatar";
import { fetchFeedPostsByUser, type FeedPost } from "../utils/feedApi";
import { getSpotTitle } from "../utils/getSpotTitle";
import { openSpotViewerFromRoot } from "../utils/openSpotFromAnyTab";
import {
  fetchReviewsByUserId,
  fetchSpotById,
  spotReviewPhotoUrls,
  spotReviewPrimaryId,
  spotReviewSpotLabel,
  type SpotReview,
} from "../utils/spotsApi";
import { createDirectConversation } from "../utils/chatApi";
import ActionOptionsSheet, {
  type ActionOption,
  type AnchorRect,
} from "../components/ActionOptionsSheet";
import Button from "../components/Button";
import ReportConfirmModal from "../components/ReportConfirmModal";
import { spotCoverUrl } from "../utils/spotCover";

type ProfileListRow = FeedPost | StudySpot | SpotReview;

type PublicRelationship =
  | "none"
  | "pending_sent"
  | "pending_received"
  | "friends"
  | "self";

type PublicUser = {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  bio?: string | null;
  profile_photo?: string | null;
  school?: string | null;
  field_of_study?: string | null;
  city?: string | null;
  country?: string | null;
  friends_count?: number | null;
  spots_created_count?: number | null;
  communities_joined_count?: number | null;
};

type PublicProfileResponse = {
  user?: PublicUser;
  profile?: PublicUser;
  relationship?: PublicRelationship;
  error?: string;
};

type Props = NativeStackScreenProps<RootStackParamList, "PublicProfile">;

function getDisplayName(user?: PublicUser | null) {
  const fullName = [user?.first_name, user?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  return fullName || user?.username || "StudySpotr user";
}

function getResponseMessage(data: unknown, fallback: string) {
  if (
    data &&
    typeof data === "object" &&
    "error" in data &&
    typeof data.error === "string"
  ) {
    return data.error;
  }

  if (
    data &&
    typeof data === "object" &&
    "message" in data &&
    typeof data.message === "string"
  ) {
    return data.message;
  }

  return fallback;
}

function tabEmptyLabel(mainTab: PublicProfileMainTabKey): string {
  if (mainTab === "posts") return "No posts yet.";
  if (mainTab === "spots") return "No spots listed yet.";
  return "No reviews yet.";
}

/** Matches loaded header: hero row, stats beside avatar, bio, actions, tabs, grid (#6). */
function PublicProfileLoadingSkeleton() {
  const winW = Dimensions.get("window").width;
  const pad = 16 * 2;
  const colGaps = 2 * 2;
  const tileW = Math.max(56, (winW - pad - colGaps) / 3) - 2;
  const tileH = tileW / 0.78;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.skeletonScroll}
    >
      <View style={styles.heroRow}>
        <SkeletonBox width={92} height={92} radius={46} />
        <View style={styles.heroMain}>
          <SkeletonBox width="76%" height={22} radius={11} />
          <SkeletonBox
            width="38%"
            height={14}
            radius={7}
            style={{ marginTop: 8 }}
          />
          <View style={styles.statsRow}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.statCell}>
                <SkeletonBox
                  width="52%"
                  height={17}
                  radius={9}
                  style={{ alignSelf: "center" }}
                />
                <SkeletonBox
                  width="78%"
                  height={11}
                  radius={6}
                  style={{ marginTop: 7, alignSelf: "center" }}
                />
              </View>
            ))}
          </View>
        </View>
      </View>

      <View style={styles.skeletonBioBlock}>
        <SkeletonBox width="100%" height={14} radius={7} />
        <SkeletonBox
          width="68%"
          height={14}
          radius={7}
          style={{ marginTop: 8 }}
        />
      </View>

      <View style={styles.actionButtonsRow}>
        <SkeletonBox height={42} radius={12} style={{ flex: 1 }} />
        <SkeletonBox height={42} radius={12} style={{ flex: 1 }} />
      </View>

      <SkeletonBox
        width="100%"
        height={52}
        radius={12}
        style={{ marginTop: 14 }}
      />

      <View style={styles.skeletonGridWrap}>
        {[0, 1, 2].map((row) => (
          <View key={row} style={styles.skeletonGridRow}>
            {[0, 1, 2].map((col) => (
              <View key={`${row}-${col}`} style={styles.skeletonGridTile}>
                <SkeletonBox width={tileW} height={tileH} radius={4} />
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export default function PublicProfileScreen({ navigation, route }: Props) {
  const rootNavigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { token, profile: authProfile } = useAuth();
  const { userId } = route.params;
  const { spots } = useSpots();

  // Session cache: revisiting a profile paints instantly, then refreshes
  // quietly (no skeleton) when the copy is more than a few seconds old.
  const cacheUserId = authProfile?.userProfile?.id;
  const profileCacheName = `profile:${userId}`;
  const postsCacheName = `profile-posts:${userId}`;
  const reviewsCacheName = `profile-reviews:${userId}`;
  const cachedProfile = useMemo(
    () =>
      readMemCache<{
        user: PublicUser;
        relationship: PublicRelationship;
        isBlocked: boolean;
      }>(cacheUserId, profileCacheName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const cachedPosts = useMemo(
    () =>
      readMemCache<{ posts: FeedPost[]; cursor: string | null }>(
        cacheUserId,
        postsCacheName,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const cachedReviews = useMemo(
    () => readMemCache<SpotReview[]>(cacheUserId, reviewsCacheName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const userRef = useRef<PublicUser | null>(cachedProfile?.user ?? null);
  const publishedCountRef = useRef(cachedPosts?.posts.length ?? 0);
  const reviewsCountRef = useRef(cachedReviews?.length ?? 0);

  const [user, setUser] = useState<PublicUser | null>(
    cachedProfile?.user ?? null,
  );
  const [relationship, setRelationship] = useState<PublicRelationship>(
    cachedProfile?.relationship ?? "none",
  );
  const [loading, setLoading] = useState(!cachedProfile);
  const [refreshing, setRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [messageLoading, setMessageLoading] = useState(false);
  const [error, setError] = useState("");
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const [avatarLightbox, setAvatarLightbox] = useState(false);

  const [showProfileOptions, setShowProfileOptions] = useState(false);
  const [profileMenuAnchor, setProfileMenuAnchor] = useState<AnchorRect | null>(
    null,
  );
  const profileMenuWrapRef = useRef<View>(null);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blockLoading, setBlockLoading] = useState(false);
  const [isBlocked, setIsBlocked] = useState(cachedProfile?.isBlocked ?? false);
  const [showReportModal, setShowReportModal] = useState(false);

  const [mainTab, setMainTab] = useState<PublicProfileMainTabKey>("posts");
  /** True while the tab pager is dragged sideways (locks vertical scroll). */
  const [pagerSwiping, setPagerSwiping] = useState(false);

  const [publishedPosts, setPublishedPosts] = useState<FeedPost[]>(
    cachedPosts?.posts ?? [],
  );
  const [publishedCursor, setPublishedCursor] = useState<string | null>(
    cachedPosts?.cursor ?? null,
  );
  const [publishedLoading, setPublishedLoading] = useState(false);
  const [publishedError, setPublishedError] = useState<string | null>(null);

  const [reviewsList, setReviewsList] = useState<SpotReview[]>(
    cachedReviews ?? [],
  );
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState<string | null>(null);

  const [postsTailLoading, setPostsTailLoading] = useState(false);

  const loadingMoreRef = useRef(false);

  const canSeePosts = relationship === "friends" || relationship === "self";

  const avatarUri =
    typeof user?.profile_photo === "string" && user.profile_photo.trim()
      ? encodeURI(user.profile_photo.trim())
      : "";
  const displayName = getDisplayName(user);
  const avatarUser = useMemo(
    () => ({
      id: user?.id,
      first_name: user?.first_name ?? undefined,
      last_name: user?.last_name ?? undefined,
      username: user?.username ?? undefined,
      name: displayName,
    }),
    [displayName, user],
  );

  const canViewConnections =
    relationship === "friends" || relationship === "self";

  const openConnections = (kind: "friends" | "communities") => {
    if (!canViewConnections) return;
    navigation.navigate("ProfileConnections", { userId, kind });
  };

  const stats = [
    { label: "Spots", value: String(user?.spots_created_count ?? 0) },
    {
      label: "Friends",
      value: String(user?.friends_count ?? 0),
      onPress: canViewConnections
        ? () => openConnections("friends")
        : undefined,
    },
    {
      label: "Communities",
      value: String(user?.communities_joined_count ?? 0),
      onPress: canViewConnections
        ? () => openConnections("communities")
        : undefined,
    },
  ];

  const enrichPost = useCallback(
    (post: FeedPost | null): FeedPost | null => {
      if (!post || !user?.id || post.author_id !== user.id || !user)
        return post;
      if (
        post.author?.first_name ||
        post.author?.profile_photo ||
        post.author?.username
      ) {
        return post;
      }
      return {
        ...post,
        author: {
          id: user.id,
          username: user.username ?? null,
          first_name: user.first_name ?? null,
          last_name: user.last_name ?? null,
          profile_photo:
            typeof user.profile_photo === "string" ? user.profile_photo : null,
        },
      };
    },
    [user],
  );

  const userSpots = useMemo(() => {
    if (!user?.id) return [];
    return spots.filter((s) => {
      const cid = s.created_by_id;
      return typeof cid === "string" && cid === user.id;
    });
  }, [spots, user?.id]);

  async function fetchProfile(isRefresh = false) {
    if (!token) return;

    if (isRefresh) setRefreshing(true);
    else if (!userRef.current) setLoading(true);
    setError("");

    try {
      const res = await fetch(
        `${API_BASE_URL}/api/v1/users/${userId}/public-profile`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        },
      );
      const json = (await res
        .json()
        .catch(() => null)) as PublicProfileResponse | null;

      if (!res.ok) {
        throw new Error(getResponseMessage(json, `HTTP ${res.status}`));
      }

      const nextUser = json?.user ?? json?.profile ?? null;
      if (!nextUser) {
        throw new Error("Profile not found.");
      }

      userRef.current = nextUser;
      setUser(nextUser);
      setRelationship(json?.relationship ?? "none");
      setAvatarLoadFailed(false);
      let blockedNow = cachedProfile?.isBlocked ?? false;

      // Check block status
      const blockRes = await fetch(
        `${API_BASE_URL}/api/v1/users/blocked`,
        { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
      );
      if (blockRes.ok) {
        const blockJson = await blockRes.json().catch(() => null);
        const blockedUsers: { id: string }[] = blockJson?.users ?? [];
        blockedNow = blockedUsers.some((u) => u.id === userId);
        setIsBlocked(blockedNow);
      }
      writeMemCache(cacheUserId, profileCacheName, {
        user: nextUser,
        relationship: json?.relationship ?? "none",
        isBlocked: blockedNow,
      });
    } catch (err) {
      // A quiet background refresh failing shouldn't blank a profile that
      // is already on screen.
      if (!userRef.current) {
        setError(
          err instanceof Error ? err.message : "Failed to load profile.",
        );
      }
    } finally {
      if (isRefresh) setRefreshing(false);
      else setLoading(false);
    }
  }

  // Keep the cached copy in step with local actions (add friend, block...).
  useEffect(() => {
    if (!userRef.current || !user) return;
    patchMemCache(cacheUserId, profileCacheName, {
      user,
      relationship,
      isBlocked,
    });
  }, [user, relationship, isBlocked, cacheUserId, profileCacheName]);

  useEffect(() => {
    if (cachedProfile && isCacheFresh(cacheUserId, profileCacheName, DETAIL_FRESH_MS)) {
      return;
    }
    void fetchProfile();
  }, [token, userId]);

  const handleBlock = useCallback(async () => {
    if (!token) return;
    setBlockLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/users/${userId}/block`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Could not block user.");
      }
      setIsBlocked(true);
      setShowBlockConfirm(false);
      navigation.goBack();
    } catch (e) {
      Alert.alert("Error", e instanceof Error ? e.message : "Could not block user.");
    } finally {
      setBlockLoading(false);
    }
  }, [token, userId, navigation]);

  const handleUnblock = useCallback(async () => {
    if (!token) return;
    setBlockLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/users/${userId}/block`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Could not unblock user.");
      }
      setIsBlocked(false);
      setShowProfileOptions(false);
    } catch (e) {
      Alert.alert("Error", e instanceof Error ? e.message : "Could not unblock user.");
    } finally {
      setBlockLoading(false);
    }
  }, [token, userId]);

  const openProfileMenu = () => {
    const node = profileMenuWrapRef.current;
    if (!node) {
      setProfileMenuAnchor(null);
      setShowProfileOptions(true);
      return;
    }
    node.measureInWindow((x, y, width, height) => {
      setProfileMenuAnchor({ x, y, width, height });
      setShowProfileOptions(true);
    });
  };

  const profileMenuOptions = useMemo<ActionOption[]>(
    () => [
      isBlocked
        ? {
            key: "unblock",
            icon: ShieldCheck,
            label: "Unblock",
            onPress: () => void handleUnblock(),
          }
        : {
            key: "block",
            icon: ShieldBan,
            label: "Block",
            destructive: true,
            onPress: () => setShowBlockConfirm(true),
          },
      {
        key: "report",
        icon: Flag,
        label: "Report",
        destructive: true,
        onPress: () => setShowReportModal(true),
      },
    ],
    [isBlocked, handleUnblock],
  );

  async function sendProfileAction(nextRelationship: PublicRelationship) {
    if (!token) return;

    setActionLoading(true);
    const previousRelationship = relationship;
    setRelationship(nextRelationship);

    try {
      let res: Response;

      if (nextRelationship === "pending_sent") {
        res = await fetch(`${API_BASE_URL}/api/v1/users/send-friend-request`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ friend_id: userId }),
        });
      } else if (nextRelationship === "none") {
        res = await fetch(`${API_BASE_URL}/api/v1/users/friends/${userId}`, {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        });
      } else {
        res = await fetch(
          `${API_BASE_URL}/api/v1/users/friend-requests/respond`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({ friend_id: userId, decision: "accept" }),
          },
        );
      }

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(getResponseMessage(json, "Could not update follow."));
      }

      void fetchProfile(true);
    } catch (err) {
      setRelationship(previousRelationship);
      Alert.alert(
        "Error",
        err instanceof Error ? err.message : "Could not update follow.",
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function openDirectChat() {
    if (!token) {
      Alert.alert("Sign in", "Sign in to send messages.");
      return;
    }
    if (relationship === "self") return;

    setMessageLoading(true);
    try {
      const result = await createDirectConversation(token, userId);
      const peer =
        result.other_user ??
        (user
          ? {
              id: user.id,
              username: user.username ?? null,
              first_name: user.first_name ?? null,
              last_name: user.last_name ?? null,
              profile_photo: user.profile_photo ?? null,
            }
          : undefined);

      rootNavigation.navigate("ChatThread", {
        conversationId: result.conversation.id,
        peer,
      });
    } catch (e) {
      Alert.alert(
        "Message",
        e instanceof Error ? e.message : "Could not open chat.",
      );
    } finally {
      setMessageLoading(false);
    }
  }

  const loadMorePosts = useCallback(async () => {
    if (
      !canSeePosts ||
      !token ||
      loadingMoreRef.current ||
      mainTab !== "posts" ||
      !publishedCursor
    ) {
      return;
    }

    loadingMoreRef.current = true;
    setPostsTailLoading(true);
    try {
      const page = await fetchFeedPostsByUser(token, userId, {
        limit: 20,
        cursor: publishedCursor,
      });
      setPublishedPosts((prev) => [
        ...prev,
        ...page.posts.map((p) => enrichPost(p)!).filter(Boolean),
      ]);
      setPublishedCursor(page.next_cursor);
    } catch {
      //
    } finally {
      loadingMoreRef.current = false;
      setPostsTailLoading(false);
    }
  }, [canSeePosts, token, userId, mainTab, publishedCursor, enrichPost]);

  useEffect(() => {
    if (mainTab !== "posts" || !canSeePosts || !token || !user?.id || loading)
      return;

    const authToken = token;

    let cancelled = false;

    async function load() {
      if (
        publishedCountRef.current > 0 &&
        isCacheFresh(cacheUserId, postsCacheName, DETAIL_FRESH_MS)
      ) {
        return;
      }
      if (publishedCountRef.current === 0) setPublishedLoading(true);
      setPublishedError(null);
      try {
        const page = await fetchFeedPostsByUser(authToken, userId, {
          limit: 20,
        });
        if (cancelled) return;
        const nextPosts = page.posts
          .map((p) => enrichPost(p)!)
          .filter(Boolean);
        publishedCountRef.current = nextPosts.length;
        setPublishedPosts(nextPosts);
        setPublishedCursor(page.next_cursor);
        writeMemCache(cacheUserId, postsCacheName, {
          posts: nextPosts,
          cursor: page.next_cursor,
        });
      } catch (e) {
        if (!cancelled && publishedCountRef.current === 0)
          setPublishedError(
            e instanceof Error ? e.message : "Could not load posts.",
          );
      } finally {
        if (!cancelled) setPublishedLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [mainTab, canSeePosts, token, userId, user?.id, loading, enrichPost]);

  useEffect(() => {
    if (!userId || mainTab !== "reviews" || loading) return;
    let cancelled = false;
    void (async () => {
      if (
        reviewsCountRef.current > 0 &&
        isCacheFresh(cacheUserId, reviewsCacheName, DETAIL_FRESH_MS)
      ) {
        return;
      }
      if (reviewsCountRef.current === 0) setReviewsLoading(true);
      setReviewsError(null);
      try {
        const r = await fetchReviewsByUserId(userId, { token });
        if (!cancelled) {
          reviewsCountRef.current = r.length;
          setReviewsList(r);
          writeMemCache(cacheUserId, reviewsCacheName, r);
        }
      } catch (e) {
        if (!cancelled && reviewsCountRef.current === 0)
          setReviewsError(
            e instanceof Error ? e.message : "Could not load reviews.",
          );
      } finally {
        if (!cancelled) setReviewsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mainTab, userId, token, loading]);

  const listData = useMemo(() => {
    if (mainTab === "posts") return canSeePosts ? publishedPosts : [];
    if (mainTab === "spots") return userSpots;
    if (mainTab === "reviews") return reviewsList;
    return [];
  }, [canSeePosts, mainTab, publishedPosts, userSpots, reviewsList]) as ProfileListRow[];

  const listLoading =
    mainTab === "posts"
      ? canSeePosts && publishedLoading
      : mainTab === "reviews"
        ? reviewsLoading
        : false;

  const listError =
    mainTab === "posts"
      ? publishedError
      : mainTab === "reviews"
        ? reviewsError
        : null;

  const primaryAction =
    relationship === "friends"
      ? { label: "Unfollow", next: "none" as const, muted: true }
      : relationship === "pending_sent"
        ? { label: "Requested", next: "none" as const, muted: true }
        : relationship === "pending_received"
          ? { label: "Accept", next: "friends" as const, muted: false }
          : relationship === "self"
            ? null
            : {
                label: "Follow",
                next: "pending_sent" as PublicRelationship,
                muted: false,
              };

  async function reloadTabDataWhileRefreshingProfile() {
    if (!userId) return;
    const authTok = token;

    try {
      if (mainTab === "posts" && canSeePosts && authTok) {
        setPublishedLoading(true);
        const page = await fetchFeedPostsByUser(authTok, userId, {
          limit: 20,
        });
        setPublishedPosts(
          page.posts.map((p) => enrichPost(p)!).filter(Boolean),
        );
        setPublishedCursor(page.next_cursor);
      } else if (mainTab === "reviews") {
        setReviewsLoading(true);
        const r = await fetchReviewsByUserId(userId, { token: authTok });
        setReviewsList(r);
      }
    } catch {
      //
    } finally {
      setPublishedLoading(false);
      setReviewsLoading(false);
    }
  }

  const openSpot = useCallback(
    (spot: StudySpot) => {
      openSpotViewerFromRoot(rootNavigation, spot);
    },
    [rootNavigation],
  );

  const openReviewSpot = useCallback(
    async (review: SpotReview) => {
      const sidRaw = review.spot_id;
      const sid =
        typeof sidRaw === "string"
          ? sidRaw.trim()
          : typeof sidRaw === "number"
            ? String(sidRaw).trim()
            : "";
      if (!sid) {
        Alert.alert("Unavailable", "This review is missing spot information.");
        return;
      }

      try {
        const fetched = await fetchSpotById(sid);
        if (fetched) openSpotViewerFromRoot(rootNavigation, fetched);
        else Alert.alert("Unavailable", "Could not load that spot.");
      } catch (e) {
        Alert.alert(
          "Error",
          e instanceof Error ? e.message : "Could not open spot.",
        );
      }
    },
    [rootNavigation],
  );

  const renderSpotRow = ({ item }: { item: StudySpot }) => (
    <TouchableOpacity
      style={styles.spotCard}
      activeOpacity={0.85}
      onPress={() => openSpot(item)}
    >
      {spotCoverUrl(item) ? (
        <Image
          source={{ uri: encodeURI(spotCoverUrl(item) as string) }}
          style={styles.spotThumb}
        />
      ) : (
        <View style={[styles.spotThumb, styles.spotThumbPlaceholder]}>
          <MapPin size={22} color={Colors.primary} />
        </View>
      )}
      <View style={styles.spotBody}>
        <Text style={styles.spotTitle} numberOfLines={2}>
          {getSpotTitle(item)}
        </Text>
        {typeof item.address === "string" && !!item.address.trim() ? (
          <Text style={styles.spotSub} numberOfLines={2}>
            {item.address.trim()}
          </Text>
        ) : null}
      </View>
      <View style={styles.spotChevron}>
        <ChevronRight size={18} color="#B0B4BA" strokeWidth={2.2} />
      </View>
    </TouchableOpacity>
  );

  const renderReviewRow = ({ item }: { item: SpotReview }) => {
    const spotLabel = spotReviewSpotLabel(item);

    const photos = spotReviewPhotoUrls(item);
    const rating =
      typeof item.rating === "number"
        ? item.rating
        : typeof item.rating === "string"
          ? Number(item.rating)
          : NaN;
    const content =
      typeof item.content === "string" && item.content.trim()
        ? item.content.trim()
        : "";

    return (
      <TouchableOpacity
        style={styles.reviewCard}
        activeOpacity={0.85}
        onPress={() => void openReviewSpot(item)}
      >
        <View style={styles.reviewTop}>
          <Text style={styles.reviewSpotName} numberOfLines={2}>
            {spotLabel}
          </Text>
          <View style={styles.reviewMeta}>
            {!Number.isNaN(rating) && rating >= 0 ? (
              <View style={styles.reviewStarsRow}>
                <Star size={16} color={Colors.accent} />
                <Text style={styles.reviewRating}>{rating.toFixed(1)}</Text>
              </View>
            ) : null}
            <ChevronRight size={18} color="#B0B4BA" strokeWidth={2.2} />
          </View>
        </View>
        {content ? (
          <Text style={styles.reviewExcerpt} numberOfLines={3}>
            {content}
          </Text>
        ) : null}
        {photos.length > 0 ? (
          <Image
            source={{ uri: photos[0] }}
            style={styles.reviewThumb}
            resizeMode="cover"
          />
        ) : null}
      </TouchableOpacity>
    );
  };

  const openPostDetail = useCallback(
    (post: FeedPost) => {
      if (!user?.id) return;
      const headerTitle = user.username?.trim()
        ? `@${user.username.trim()}`
        : displayName;
      rootNavigation.navigate("UserPostsFeed", {
        userId: user.id,
        source: "posts",
        initialPostId: post.id,
        title: headerTitle,
        subtitle: "Posts",
        initialPosts: publishedPosts,
        initialCursor: publishedCursor,
      });
    },
    [
      rootNavigation,
      user?.id,
      user?.username,
      displayName,
      publishedPosts,
      publishedCursor,
    ],
  );

  const isGridTab = canSeePosts && mainTab === "posts";

  function keyExtractor(item: ProfileListRow, index: number): string {
    if (mainTab === "posts") return (item as FeedPost).id;
    if (mainTab === "spots") return (item as StudySpot).id ?? `spot-${index}`;
    const r = item as SpotReview;
    const rid = spotReviewPrimaryId(r) ?? `rev-${index}`;
    return `${rid}_${index}`;
  }

  function renderItem({ item }: { item: FeedPost | StudySpot | SpotReview }) {
    if (mainTab === "posts") {
      return (
        <ProfilePostGridTile
          post={item as FeedPost}
          onPress={() => openPostDetail(item as FeedPost)}
        />
      );
    }
    if (mainTab === "spots") return renderSpotRow({ item: item as StudySpot });
    return renderReviewRow({ item: item as SpotReview });
  }

  const paneLoading = (tab: PublicProfileMainTabKey) =>
    tab === "posts"
      ? canSeePosts && publishedLoading
      : tab === "reviews"
        ? reviewsLoading
        : false;
  const paneError = (tab: PublicProfileMainTabKey) =>
    tab === "posts" ? publishedError : tab === "reviews" ? reviewsError : null;

  /** One tab's content; every tab is mounted side by side in the pager. */
  const renderPane = (tab: PublicProfileMainTabKey, isActive: boolean) => {
    const items: unknown[] =
      tab === "posts"
        ? canSeePosts
          ? publishedPosts
          : []
        : tab === "spots"
          ? userSpots
          : reviewsList;

    if (items.length === 0) {
      if (!isActive || paneLoading(tab)) {
        return <ActivityIndicator style={styles.emptySpinner} />;
      }
      const err = paneError(tab);
      if (err) return <Text style={styles.inlineError}>{err}</Text>;
      if (tab === "posts") {
        return (
          <View style={styles.emptyCenter}>
            {canSeePosts ? (
              <LayoutGrid size={44} color="#C5C9CE" strokeWidth={1.6} />
            ) : (
              <Lock size={44} color="#C5C9CE" strokeWidth={1.6} />
            )}
            <Text style={styles.emptyCenterTitle}>
              {canSeePosts ? "No posts yet" : "Posts are private"}
            </Text>
            <Text style={styles.emptyCenterBody}>
              {canSeePosts
                ? "They haven’t shared anything yet."
                : "Send a follow request to see their posts once you’re friends."}
            </Text>
          </View>
        );
      }
      return <Text style={styles.listEmptyMuted}>{tabEmptyLabel(tab)}</Text>;
    }

    if (tab === "posts") {
      const posts = items as FeedPost[];
      const rows: FeedPost[][] = [];
      for (let i = 0; i < posts.length; i += 3) rows.push(posts.slice(i, i + 3));
      return (
        <View>
          {rows.map((row, ri) => (
            <View key={`posts-${ri}`} style={styles.gridRowPub}>
              {row.map((post) => (
                <ProfilePostGridTile
                  key={post.id}
                  post={post}
                  onPress={() => openPostDetail(post)}
                />
              ))}
              {row.length < 3
                ? Array.from({ length: 3 - row.length }, (_, k) => (
                    <View key={`pad-${ri}-${k}`} style={styles.gridPadPub} />
                  ))
                : null}
            </View>
          ))}
          {isActive && postsTailLoading ? (
            <ActivityIndicator style={styles.footerSpinner} />
          ) : null}
        </View>
      );
    }

    return (
      <View style={styles.listPanePub}>
        {tab === "spots"
          ? (items as StudySpot[]).map((item, index) => (
              <View
                key={item.id ?? `spot-${index}`}
                style={index > 0 ? styles.sep : undefined}
              >
                {renderSpotRow({ item })}
              </View>
            ))
          : (items as SpotReview[]).map((item, index) => (
              <View
                key={`${spotReviewPrimaryId(item) ?? "rev"}-${index}`}
                style={index > 0 ? styles.sep : undefined}
              >
                {renderReviewRow({ item })}
              </View>
            ))}
      </View>
    );
  };

  const listHeaderEl =
    loading || !user ? null : (
      <>
        {/* Everything above the tabs keeps side padding; the tabs and the
            post grid below run edge to edge. */}
        <View style={styles.headerPad}>
        <View style={styles.heroRow}>
          {avatarUri && !avatarLoadFailed ? (
            <Pressable onPress={() => setAvatarLightbox(true)}>
              <Image
                source={{ uri: avatarUri }}
                style={styles.avatarImage}
                resizeMode="cover"
                onError={() => setAvatarLoadFailed(true)}
              />
            </Pressable>
          ) : (
            <View
              style={[
                styles.avatarFallback,
                { backgroundColor: getUserAvatarColor(avatarUser) },
              ]}
            >
              <Text style={styles.avatarInitials}>
                {getUserInitials(avatarUser)}
              </Text>
            </View>
          )}

          <View style={styles.heroMain}>
            <Text style={styles.name} numberOfLines={2}>
              {displayName}
            </Text>
            {!!user.username && (
              <Text style={styles.username}>@{user.username}</Text>
            )}
            <View style={styles.statsRow}>
              {stats.map((stat) => (
                <View key={stat.label} style={styles.statCell}>
                  <ProfileStat
                  label={stat.label}
                  value={stat.value}
                  onPress={"onPress" in stat ? stat.onPress : undefined}
                />
                </View>
              ))}
            </View>
          </View>
        </View>

        {!!user.bio && <Text style={styles.bio}>{user.bio}</Text>}

        <View style={styles.actionButtonsRow}>
          {!!primaryAction ? (
            <View style={styles.actionBtnCell}>
              <Button
                fullWidth
                label={primaryAction.label}
                variant={primaryAction.muted ? "outline" : "default"}
                disabled={actionLoading}
                loading={actionLoading}
                onPress={() => void sendProfileAction(primaryAction.next)}
              />
            </View>
          ) : null}
          {relationship === "friends" ? (
            <View style={styles.actionBtnCell}>
              <Button
                fullWidth
                label="Message"
                variant="outline"
                disabled={messageLoading}
                loading={messageLoading}
                onPress={() => void openDirectChat()}
              />
            </View>
          ) : null}
        </View>

        </View>

        <View>
          <ProfileTabsBar
            variant="public"
            mainTab={mainTab}
            onChangeMain={setMainTab}
          />
        </View>
      </>
    );

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <View style={styles.container}>
        <View style={[styles.topBar, { paddingTop: 8 }]}>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => navigation.goBack()}
            style={styles.iconButton}
          >
            <ArrowLeft size={22} color={Colors.dark} strokeWidth={2.2} />
          </TouchableOpacity>
          {!loading && user ? (
            <Text style={styles.topBarTitle} numberOfLines={1}>
              {user.username?.trim() ? `@${user.username.trim()}` : displayName}
            </Text>
          ) : (
            <Text style={styles.topBarTitle} numberOfLines={1}>
              {" "}
            </Text>
          )}
          {relationship !== "self" ? (
            <View ref={profileMenuWrapRef} collapsable={false}>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={openProfileMenu}
                style={[styles.iconButton, { backgroundColor: "#fff" }]}
              >
                <EllipsisVertical size={22} color={Colors.dark} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={[styles.iconButton, styles.iconButtonPlaceholder]} />
          )}
        </View>

        {loading && <PublicProfileLoadingSkeleton />}

        {!loading && !!error && (
          <View style={styles.stateCard}>
            <Text style={styles.emptyTitle}>Could not load profile</Text>
            <Text style={styles.emptyText}>{error}</Text>
          </View>
        )}

        {!loading && !error && user && (
          <ScrollView
            style={styles.profileList}
            contentContainerStyle={styles.flatContent}
            alwaysBounceVertical
            scrollEnabled={!pagerSwiping}
            scrollEventThrottle={64}
            showsVerticalScrollIndicator={false}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } =
                e.nativeEvent;
              if (
                contentOffset.y + layoutMeasurement.height >=
                contentSize.height - 400
              ) {
                void loadMorePosts();
              }
            }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  await fetchProfile(true);
                  await reloadTabDataWhileRefreshingProfile();
                }}
                tintColor={Colors.primary}
              />
            }
          >
            <View style={styles.headerBottomPad}>{listHeaderEl}</View>
            <SwipeTabPager<PublicProfileMainTabKey>
              order={PUBLIC_ORDER}
              active={mainTab}
              onChange={setMainTab}
              onSwipeActiveChange={setPagerSwiping}
              renderPane={renderPane}
            />
          </ScrollView>
        )}
      </View>

      {avatarUri ? (
        <Modal
          visible={avatarLightbox}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setAvatarLightbox(false)}
        >
          <Pressable
            style={styles.avatarLightboxOverlay}
            onPress={() => setAvatarLightbox(false)}
          >
            <Image
              source={{ uri: avatarUri }}
              style={styles.avatarLightboxImage}
              resizeMode="contain"
            />
          </Pressable>
        </Modal>
      ) : null}

      <ActionOptionsSheet
        visible={showProfileOptions}
        onClose={() => setShowProfileOptions(false)}
        title="Profile options"
        anchor={profileMenuAnchor}
        options={profileMenuOptions}
      />

      {/* Block confirm modal */}
      <Modal
        visible={showBlockConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowBlockConfirm(false)}
      >
        <Pressable
          style={styles.confirmBackdrop}
          onPress={() => {
            if (!blockLoading) setShowBlockConfirm(false);
          }}
        >
          <Pressable style={styles.confirmCard} onPress={() => {}}>
            <Text style={styles.confirmTitle}>
              Block {user?.username ? `@${user.username}` : displayName}?
            </Text>
            <Text style={styles.confirmBody}>
              They won't be able to see your content and you won't see theirs.
              You can unblock them later.
            </Text>
            <View style={styles.confirmActions}>
              <View style={styles.confirmActionCell}>
                <Button
                  label="Cancel"
                  variant="secondary"
                  fullWidth
                  onPress={() => setShowBlockConfirm(false)}
                  disabled={blockLoading}
                />
              </View>
              <View style={styles.confirmActionCell}>
                <Button
                  label="Block"
                  variant="destructive"
                  fullWidth
                  onPress={() => void handleBlock()}
                  disabled={blockLoading}
                  loading={blockLoading}
                />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Report modal */}
      <ReportConfirmModal
        visible={showReportModal}
        onClose={() => setShowReportModal(false)}
        contentType="user"
        contentId={userId}
        contentLabel="User"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.light,
  },
  profileList: {
    flex: 1,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 8,
    zIndex: 2,
    position: "relative",
  },
  topBarTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 16,
    color: Colors.dark,
    marginHorizontal: 8,
  },
  iconButtonPlaceholder: {
    opacity: 0,
  },
  iconButton: {
    alignItems: "center",
    backgroundColor: "transparent",
    borderRadius: 16,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  headerBottomPad: {
    paddingTop: 4,
  },
  skeletonScroll: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 44,
  },
  skeletonBioBlock: {
    marginTop: 14,
  },
  skeletonGridWrap: {
    marginTop: 12,
    gap: 0,
  },
  skeletonGridRow: {
    flexDirection: "row",
    gap: 2,
    marginBottom: 2,
  },
  skeletonGridTile: {
    flex: 1,
    maxWidth: "33.333%",
    padding: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 16,
  },
  heroMain: {
    flex: 1,
    minWidth: 0,
    paddingTop: 4,
  },
  avatarImage: {
    width: 92,
    height: 92,
    borderRadius: 46,
  },
  avatarFallback: {
    width: 92,
    height: 92,
    borderRadius: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    color: "#fff",
    fontFamily: Fonts.gabarito.bold,
    fontSize: 30,
  },
  name: {
    color: Colors.dark,
    fontFamily: Fonts.gabarito.bold,
    fontSize: 22,
    textAlign: "left",
  },
  username: {
    color: Colors.primary,
    fontFamily: Fonts.instrument.medium,
    fontSize: 14,
    marginTop: 4,
    textAlign: "left",
  },
  statsRow: {
    flexDirection: "row",
    marginTop: 12,
    width: "100%",
    justifyContent: "space-between",
    gap: 6,
  },
  statCell: {
    flex: 1,
    minWidth: 0,
  },
  actionButtonsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
    marginBottom: 4,
  },
  actionBtnCell: {
    flex: 1,
  },
  bio: {
    color: "#555",
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 14,
    textAlign: "left",
  },
  emptyCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 36,
    paddingBottom: 72,
    minHeight: 220,
  },
  emptyCenterTitle: {
    marginTop: 14,
    color: Colors.dark,
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 18,
    textAlign: "center",
  },
  emptyCenterBody: {
    marginTop: 6,
    maxWidth: 220,
    color: "#8A8F96",
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  stateCard: {
    backgroundColor: "#fff",
    borderRadius: 18,
    marginHorizontal: 20,
    marginTop: 12,
    padding: 20,
  },
  emptyTitle: {
    color: Colors.dark,
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 18,
    marginBottom: 6,
  },
  emptyText: {
    color: "#666",
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  headerPad: {
    paddingHorizontal: 16,
  },
  // Spots / reviews keep their 16px list padding, so the tab bar bleeds back
  // out to the screen edges.
  tabsBleed: {
    marginHorizontal: -16,
  },
  flatContent: {
    flexGrow: 1,
    paddingBottom: 44,
  },
  flatContentGrid: {
    gap: 0,
  },
  flatContentList: {
    paddingHorizontal: 16,
  },
  listPanePub: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  gridRowPub: {
    flexDirection: "row",
    gap: 1,
    marginBottom: 1,
  },
  gridPadPub: {
    flex: 1,
    maxWidth: "33.333%",
  },
  headerBottomPadGrid: {
    paddingBottom: 0,
  },
  gridColumnWrap: {
    gap: 1,
    marginBottom: 1,
  },
  sep: { marginTop: 4 },
  spotCard: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#eaeaea",
    overflow: "hidden",
    gap: 12,
  },
  spotThumb: {
    width: 92,
    height: 92,
    backgroundColor: "#f5f5f5",
  },
  spotThumbPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
  },
  spotBody: {
    flex: 1,
    justifyContent: "center",
    paddingVertical: 12,
    paddingRight: 4,
    gap: 4,
  },
  spotChevron: {
    alignItems: "center",
    justifyContent: "center",
    paddingRight: 10,
  },
  spotTitle: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 17,
    color: Colors.dark,
  },
  spotSub: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 13,
    color: "#666",
    lineHeight: 18,
  },
  reviewCard: {
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#eaeaea",
    padding: 14,
    gap: 8,
  },
  reviewTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  reviewSpotName: {
    flex: 1,
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 17,
    color: Colors.dark,
  },
  reviewMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    flexShrink: 0,
  },
  reviewStarsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  reviewRating: {
    fontFamily: Fonts.instrument.semiBold,
    fontSize: 15,
    color: Colors.dark,
  },
  reviewExcerpt: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    color: "#555",
    lineHeight: 20,
  },
  reviewThumb: {
    marginTop: 4,
    width: "100%",
    height: 140,
    borderRadius: 12,
    backgroundColor: "#f0f0f0",
  },
  listEmptyMuted: {
    textAlign: "center",
    marginTop: 16,
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    color: "#888",
  },
  emptySpinner: {
    marginVertical: 24,
  },
  inlineError: {
    textAlign: "center",
    fontFamily: Fonts.instrument.medium,
    color: Colors.accent,
    marginVertical: 16,
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: 8,
  },
  footerSpinner: {
    paddingVertical: 16,
  },
  avatarLightboxOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.9)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarLightboxImage: {
    width: Dimensions.get("window").width - 48,
    height: Dimensions.get("window").width - 48,
    borderRadius: 16,
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  confirmCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 24,
    gap: 12,
  },
  confirmTitle: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 20,
    color: Colors.dark,
    textAlign: "center",
  },
  confirmBody: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    color: "#555",
    textAlign: "center",
    lineHeight: 22,
  },
  confirmActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  confirmActionCell: {
    flex: 1,
  },
});
