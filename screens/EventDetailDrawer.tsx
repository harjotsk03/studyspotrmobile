import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Linking,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CalendarDays,
  Check,
  ExternalLink,
  Flag,
  MapPin,
  Pencil,
  Share2,
  Trash2,
} from "lucide-react-native";
import { useNavigation } from "@react-navigation/native";
import type {
  NavigationProp,
  ParamListBase,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";
import { API_BASE_URL } from "../constants/Api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getUserAvatarColor, getUserInitials } from "../utils/avatar";
import type { RootStackParamList } from "../types/navigation";
import ShareToFriendsSheet from "../components/ShareToFriendsSheet";
import { patchSharedAttachmentEventCache } from "../components/SharedAttachmentPreview";
import Button from "../components/Button";
import ReportConfirmModal from "../components/ReportConfirmModal";

// ─── Shared Types ─────────────────────────────────────────────────────────────

export interface Attendee {
  id: string;
  name: string;
  avatar_url?: string;
}

export type RsvpStatus = "going" | "pending" | null;

export interface CommunityEvent {
  id: string;
  title: string;
  description?: string;
  start_time: string;
  end_time?: string;
  location?: string;
  is_online?: boolean;
  meeting_url?: string;
  event_type?: string;
  max_attendees?: number | null;
  attendee_count?: number;
  attendees?: Attendee[];
  user_rsvp_status?: RsvpStatus;
  /** How people RSVP: in the app (default), via an external link, or not at all. */
  rsvp_mode?: "in_app" | "external" | "none" | null;
  rsvp_url?: string | null;
  rsvp_label?: string | null;
  created_by?: string;
  created_by_id?: string;
  community_id?: string;
}

// ─── Shared Helper ────────────────────────────────────────────────────────────

export function formatDate(iso: string) {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString("en-US", { day: "2-digit" }),
    month: d.toLocaleDateString("en-US", { month: "short" }).toUpperCase(),
    time: d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }),
    full: d.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
  };
}

// ─── Confetti particles ───────────────────────────────────────────────────────

const PARTICLE_COLORS = [
  Colors.primary,
  Colors.accent,
  "#16A34A",
  "#EF4444",
  "#8B5CF6",
  "#EC4899",
];

const PARTICLE_DIRS = [
  { x: -66, y: -50 },
  { x: 66, y: -50 },
  { x: -80, y: 4 },
  { x: 80, y: 4 },
  { x: -44, y: 56 },
  { x: 44, y: 56 },
];

// ─── RSVP Badge (self-animates on mount) ─────────────────────────────────────

function RsvpBadge({ type }: { type: "going" | "pending" }) {
  const scale = useRef(new Animated.Value(0)).current;
  const rotateProgress = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(20)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Entry animation — big overshoot bounce
    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        useNativeDriver: true,
        damping: 5,
        stiffness: 380,
        mass: 0.55,
      }),
      Animated.spring(rotateProgress, {
        toValue: 1,
        useNativeDriver: true,
        damping: 6,
        stiffness: 240,
      }),
      Animated.spring(ty, {
        toValue: 0,
        useNativeDriver: true,
        damping: 9,
        stiffness: 260,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 80,
        useNativeDriver: true,
      }),
    ]).start();

    // Pulse ring fires slightly after the badge settles
    if (type === "going") {
      setTimeout(() => {
        pulseScale.setValue(0.85);
        Animated.parallel([
          Animated.timing(pulseScale, {
            toValue: 2.6,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(pulseOpacity, {
            toValue: 0,
            duration: 600,
            useNativeDriver: true,
          }),
        ]).start();
      }, 200);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rotate = rotateProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ["-30deg", "0deg"],
    extrapolate: "extend",
  });

  const isGoing = type === "going";

  return (
    <View style={badgeStyles.wrapper}>
      {/* Green pulse ring — only for "going" */}
      {isGoing && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            badgeStyles.pulseRing,
            {
              opacity: pulseOpacity,
              transform: [{ scale: pulseScale }],
            },
          ]}
        />
      )}

      <Animated.View
        style={[
          badgeStyles.badge,
          isGoing ? badgeStyles.goingBg : badgeStyles.pendingBg,
          { opacity, transform: [{ scale }, { translateY: ty }] },
        ]}
      >
        {isGoing && (
          <View style={badgeStyles.checkCircle}>
            <Check size={12} color="#fff" strokeWidth={3} />
          </View>
        )}
        <Text
          style={[
            badgeStyles.text,
            isGoing ? badgeStyles.goingText : badgeStyles.pendingText,
          ]}
        >
          {isGoing ? "You\u2019re going!" : "Pending approval"}
        </Text>
      </Animated.View>
    </View>
  );
}

const badgeStyles = StyleSheet.create({
  wrapper: {
    alignSelf: "flex-start",
    marginBottom: 16,
  },
  pulseRing: {
    borderRadius: 20,
    backgroundColor: "#16A34A",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    fontFamily: Fonts.instrument.medium,
    gap: 6,
  },
  goingBg: { backgroundColor: "#DCFCE7" },
  pendingBg: { backgroundColor: "#FEF3C7" },
  checkCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    fontFamily: Fonts.instrument.semiBold,
    fontSize: 13,
  },
  goingText: { color: "#16A34A" },
  pendingText: { color: "#92400E" },
});

// ─── Attendee Avatar ──────────────────────────────────────────────────────────

const AVATAR_SIZE = 40;

function AttendeeAvatar({
  attendee,
  index,
}: {
  attendee: Attendee;
  index: number;
}) {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={() =>
        navigation.navigate("PublicProfile", { userId: attendee.id })
      }
      style={[
        styles.avatarCircle,
        { backgroundColor: getUserAvatarColor(attendee) },
        index > 0 && styles.avatarOverlap,
      ]}
    >
      {attendee.avatar_url ? (
        <Image
          source={{ uri: attendee.avatar_url }}
          style={styles.avatarImage}
        />
      ) : (
        <Text style={styles.avatarInitial}>
          {getUserInitials(attendee)}
        </Text>
      )}
    </TouchableOpacity>
  );
}

// ─── EventDetailDrawer ────────────────────────────────────────────────────────

interface EventDetailDrawerProps {
  event: CommunityEvent | null;
  visible: boolean;
  onClose: () => void;
  communityId: string;
  token: string | null;
  /** Whether the parent community is open to the public */
  communityIsPublic: boolean;
  /** The current user's role in the community (undefined = not a member) */
  userCommunityRole?: string;
  onAttendanceChange?: (
    eventId: string,
    newCount: number,
    newStatus: RsvpStatus,
  ) => void;
  canDeleteEvent?: boolean;
  onEventDeleted?: (eventId: string) => void;
}

export default function EventDetailDrawer({
  event,
  visible,
  onClose,
  communityId,
  token,
  communityIsPublic,
  userCommunityRole,
  onAttendanceChange,
  canDeleteEvent = false,
  onEventDeleted,
}: EventDetailDrawerProps) {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { showToast } = useToast();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const currentUserId = profile?.userProfile?.id;
  const translateY = useRef(new Animated.Value(800)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const [modalVisible, setModalVisible] = useState(false);
  const [detailEvent, setDetailEvent] = useState<CommunityEvent | null>(null);

  const [rsvpStatus, setRsvpStatus] = useState<RsvpStatus>(null);
  const [attendeeCount, setAttendeeCount] = useState(0);
  const [actionLoading, setActionLoading] = useState(false);
  const [leaveConfirmVisible, setLeaveConfirmVisible] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [showEventReportModal, setShowEventReportModal] = useState(false);

  // Local community membership state (for when user joins from the drawer)
  const [communityJoinStatus, setCommunityJoinStatus] = useState<
    "pending" | "accepted" | null
  >(null);
  const [communityJoinLoading, setCommunityJoinLoading] = useState(false);

  // Confirm overlay
  const confirmScale = useRef(new Animated.Value(0.88)).current;
  const confirmOpacity = useRef(new Animated.Value(0)).current;

  // Footer slide transition
  const footerSlideY = useRef(new Animated.Value(0)).current;
  const footerFade = useRef(new Animated.Value(1)).current;

  // Count bounce
  const countBounce = useRef(new Animated.Value(1)).current;
  const prevCountRef = useRef<number | undefined>(undefined);
  const prevRsvpRef = useRef<RsvpStatus | undefined>(undefined);

  // Confetti particles
  const particles = useRef(
    PARTICLE_DIRS.map(() => ({
      x: new Animated.Value(0),
      y: new Animated.Value(0),
      opacity: new Animated.Value(0),
      scale: new Animated.Value(0),
    })),
  ).current;

  // ── Animation helpers ────────────────────────────────────────────────────

  const animateIn = useCallback(() => {
    translateY.setValue(800);
    backdropOpacity.setValue(0);
    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        damping: 22,
        stiffness: 200,
        mass: 0.9,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();
  }, [backdropOpacity, translateY]);

  const animateOut = useCallback(
    (cb?: () => void) => {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: 800,
          duration: 280,
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 220,
          useNativeDriver: true,
        }),
      ]).start(() => {
        setModalVisible(false);
        setDetailEvent(null);
        cb?.();
      });
    },
    [backdropOpacity, translateY],
  );

  /**
   * Slides old button down + out, calls updateState (React re-renders),
   * then springs the new button up from below.
   */
  function animateFooterSwap(updateState: () => void) {
    Animated.parallel([
      Animated.timing(footerSlideY, {
        toValue: 28,
        duration: 110,
        useNativeDriver: true,
      }),
      Animated.timing(footerFade, {
        toValue: 0,
        duration: 100,
        useNativeDriver: true,
      }),
    ]).start(() => {
      updateState();
      footerSlideY.setValue(-22);
      Animated.parallel([
        Animated.spring(footerSlideY, {
          toValue: 0,
          useNativeDriver: true,
          damping: 10,
          stiffness: 320,
          mass: 0.65,
        }),
        Animated.timing(footerFade, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    });
  }

  function burstParticles() {
    particles.forEach((p, i) => {
      p.x.setValue(0);
      p.y.setValue(0);
      p.opacity.setValue(1);
      p.scale.setValue(1);
      const dir = PARTICLE_DIRS[i];
      Animated.parallel([
        Animated.spring(p.x, {
          toValue: dir.x,
          useNativeDriver: true,
          damping: 14,
          stiffness: 70,
        }),
        Animated.spring(p.y, {
          toValue: dir.y,
          useNativeDriver: true,
          damping: 14,
          stiffness: 70,
        }),
        Animated.timing(p.opacity, {
          toValue: 0,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(p.scale, {
          toValue: 0.1,
          duration: 600,
          useNativeDriver: true,
        }),
      ]).start();
    });
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────

  useEffect(() => {
    if (visible && event) {
      prevRsvpRef.current = undefined;
      prevCountRef.current = undefined;
      footerFade.setValue(1);
      footerSlideY.setValue(0);
      countBounce.setValue(1);
      setCommunityJoinStatus(null);
      setDetailEvent(event);
      setRsvpStatus(event.user_rsvp_status ?? null);
      setAttendeeCount(event.attendee_count ?? 0);
      setModalVisible(true);
    }
  }, [visible, event, footerFade, footerSlideY, countBounce]);

  useEffect(() => {
    if (modalVisible) {
      animateIn();
      if (event?.id) void fetchDetail(event.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalVisible]);

  useEffect(() => {
    if (!visible && modalVisible) animateOut(onClose);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Count bounce when attendeeCount changes
  useEffect(() => {
    const prev = prevCountRef.current;
    prevCountRef.current = attendeeCount;
    if (prev === undefined || prev === attendeeCount) return;
    const joining = attendeeCount > prev;
    countBounce.setValue(joining ? 1.65 : 0.6);
    Animated.spring(countBounce, {
      toValue: 1,
      useNativeDriver: true,
      damping: 5,
      stiffness: 240,
      mass: 0.5,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendeeCount]);

  // ── API calls ────────────────────────────────────────────────────────────

  async function fetchDetail(eventId: string) {
    if (!token) return;
    // Try the community-scoped GET first when we know the community, then
    // fall back to the flat `/events/:id` endpoint so standalone events
    // (no parent community) also pick up fresh `user_rsvp_status` /
    // `attendee_count` from the backend when the drawer opens. Without
    // this, re-opening the drawer for an event you already RSVPed to —
    // from anywhere that snapshot data is stale (e.g. a chat preview
    // cache) — would keep showing "Join Event" until app restart.
    const urls: string[] = [];
    if (communityId) {
      urls.push(
        `${API_BASE_URL}/api/v1/communities/${communityId}/events/${eventId}`,
      );
    }
    urls.push(`${API_BASE_URL}/api/v1/events/${eventId}`);

    for (const url of urls) {
      try {
        const res = await fetch(url, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        });
        if (!res.ok) continue;
        const json = await res.json().catch(() => null);
        if (!json || typeof json !== "object") continue;
        const fetched: CommunityEvent =
          ((json as Record<string, unknown>).event as CommunityEvent) ??
          (json as CommunityEvent);
        if (!fetched || typeof fetched !== "object" || !fetched.id) continue;
        setDetailEvent((prev) => ({ ...prev, ...fetched }));
        setRsvpStatus(fetched.user_rsvp_status ?? null);
        setAttendeeCount(fetched.attendee_count ?? 0);
        // Keep the chat-preview cache in lock-step so the next render of
        // the shared-attachment card (or the drawer reopen) doesn't fall
        // back to stale snapshot data.
        patchSharedAttachmentEventCache(communityId, eventId, fetched);
        return;
      } catch {
        // Try the next URL.
      }
    }
    // All endpoints fell through — keep snapshot data so the user still
    // sees whatever we opened with.
  }

  async function handleJoin() {
    if (!token || !detailEvent) return;
    setActionLoading(true);
    try {
      // Use the event-scoped RSVP route — it works for standalone events
      // (no community) and community-linked events alike, so we don't need
      // to branch on whether `communityId` is populated. Backend derives
      // the community context from the event itself and still enforces
      // private-community membership checks when applicable.
      const res = await fetch(
        `${API_BASE_URL}/api/v1/events/${detailEvent.id}/join`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          // Some backend middleware (and a few proxies) reject POSTs with no
          // body — send an empty JSON object so the standalone /events/:id
          // route always reaches the handler with a parsed payload.
          body: JSON.stringify({}),
        },
      );
      const json = await res.json().catch(() => null);
      if (res.ok) {
        const newStatus: RsvpStatus =
          json?.rsvp?.status ?? json?.status ?? "going";
        const newCount =
          newStatus === "going" ? attendeeCount + 1 : attendeeCount;

        // Celebrate!
        burstParticles();

        // Sync the shared-attachment cache so re-opening the drawer from a
        // chat preview shows "Leave Event" instead of stale "Join Event".
        patchSharedAttachmentEventCache(communityId, detailEvent.id, {
          user_rsvp_status: newStatus,
          attendee_count: newCount,
        });

        animateFooterSwap(() => {
          setRsvpStatus(newStatus);
          setAttendeeCount(newCount);
          onAttendanceChange?.(detailEvent.id, newCount, newStatus);
          setActionLoading(false);
        });
      } else {
        setActionLoading(false);
        const msg =
          (json && typeof json === "object" && typeof json.error === "string"
            ? json.error
            : null) ?? `Could not RSVP (HTTP ${res.status}).`;
        Alert.alert("Couldn't join event", msg);
      }
    } catch (err) {
      setActionLoading(false);
      Alert.alert(
        "Couldn't join event",
        err instanceof Error ? err.message : "Network error. Please try again.",
      );
    }
  }

  function openLeaveConfirm() {
    setLeaveConfirmVisible(true);
    confirmScale.setValue(0.88);
    confirmOpacity.setValue(0);
    Animated.parallel([
      Animated.spring(confirmScale, {
        toValue: 1,
        useNativeDriver: true,
        damping: 18,
        stiffness: 260,
        mass: 0.7,
      }),
      Animated.timing(confirmOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }

  function closeLeaveConfirm(cb?: () => void) {
    Animated.parallel([
      Animated.timing(confirmScale, {
        toValue: 0.88,
        duration: 150,
        useNativeDriver: true,
      }),
      Animated.timing(confirmOpacity, {
        toValue: 0,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setLeaveConfirmVisible(false);
      cb?.();
    });
  }

  function openDeleteConfirm() {
    setDeleteConfirmVisible(true);
    confirmScale.setValue(0.88);
    confirmOpacity.setValue(0);
    Animated.parallel([
      Animated.spring(confirmScale, {
        toValue: 1,
        useNativeDriver: true,
        damping: 18,
        stiffness: 260,
        mass: 0.7,
      }),
      Animated.timing(confirmOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }

  function closeDeleteConfirm(cb?: () => void) {
    Animated.parallel([
      Animated.timing(confirmScale, {
        toValue: 0.88,
        duration: 150,
        useNativeDriver: true,
      }),
      Animated.timing(confirmOpacity, {
        toValue: 0,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setDeleteConfirmVisible(false);
      cb?.();
    });
  }

  async function handleLeave() {
    if (!token || !detailEvent) return;
    setActionLoading(true);
    try {
      // Same event-scoped route as join — works for standalone events
      // as well as community-linked ones.
      const res = await fetch(
        `${API_BASE_URL}/api/v1/events/${detailEvent.id}/leave`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        },
      );
      if (res.ok) {
        const newCount = Math.max(
          0,
          attendeeCount - (rsvpStatus === "going" ? 1 : 0),
        );
        // Sync the shared-attachment cache so re-opening from chat shows
        // "Join Event" again (and not the stale "Leave Event").
        patchSharedAttachmentEventCache(communityId, detailEvent.id, {
          user_rsvp_status: null,
          attendee_count: newCount,
        });
        animateFooterSwap(() => {
          setRsvpStatus(null);
          setAttendeeCount(newCount);
          onAttendanceChange?.(detailEvent.id, newCount, null);
          setActionLoading(false);
        });
      } else {
        setActionLoading(false);
        const json = await res.json().catch(() => null);
        const msg =
          (json && typeof json === "object" && typeof json.error === "string"
            ? json.error
            : null) ?? `Could not leave (HTTP ${res.status}).`;
        Alert.alert("Couldn't leave event", msg);
      }
    } catch (err) {
      setActionLoading(false);
      Alert.alert(
        "Couldn't leave event",
        err instanceof Error ? err.message : "Network error. Please try again.",
      );
    }
  }

  const isCreator = Boolean(
    currentUserId &&
      detailEvent &&
      (detailEvent.created_by === currentUserId ||
        detailEvent.created_by_id === currentUserId),
  );
  const isCommunityAdmin =
    userCommunityRole === "admin" || userCommunityRole === "owner";
  const canManageEvent = canDeleteEvent || isCreator || isCommunityAdmin;

  async function openExternalRsvp(url: string) {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert("Couldn't open link", "Try opening it from your browser.");
    }
  }

  function handleEditEvent() {
    if (!detailEvent) return;
    onClose();
    navigation.navigate("CreateEvent", {
      communityId: communityId || undefined,
      event: detailEvent,
    });
  }

  async function handleDeleteEvent() {
    if (!token || !detailEvent || !canManageEvent) return;

    setDeleteLoading(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/v1/events/${detailEvent.id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        },
      );

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(
          data?.error || data?.message || "Could not delete this event.",
        );
      }

      const deletedEventId = detailEvent.id;
      showToast("Event deleted");
      closeDeleteConfirm(() => {
        animateOut(() => {
          onEventDeleted?.(deletedEventId);
          onClose();
        });
      });
    } catch (err) {
      Alert.alert(
        "Delete failed",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      setDeleteLoading(false);
    }
  }

  function handleShare() {
    if (!detailEvent) return;
    setShareSheetOpen(true);
  }

  async function handleJoinCommunity() {
    if (!token) return;
    setCommunityJoinLoading(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/v1/communities/${communityId}/join`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        },
      );
      const json = await res.json();
      if (res.ok) {
        const status: "pending" | "accepted" =
          json.membership?.status ?? json.status ?? "pending";
        setCommunityJoinStatus(status);
      }
    } catch {
      // silent
    } finally {
      setCommunityJoinLoading(false);
    }
  }

  // ── Swipe-to-dismiss ─────────────────────────────────────────────────────

  const handleDismiss = useCallback(() => {
    animateOut(onClose);
  }, [animateOut, onClose]);

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gs) =>
        gs.dy > 6 && Math.abs(gs.dy) > Math.abs(gs.dx),
      onPanResponderMove: (_, gs) => {
        if (gs.dy > 0) translateY.setValue(gs.dy);
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dy > 140 || gs.vy > 0.6) {
          animateOut(onClose);
        } else {
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver: true,
            damping: 22,
            stiffness: 200,
          }).start();
        }
      },
    }),
  ).current;

  // ── Render ───────────────────────────────────────────────────────────────

  if (!modalVisible || !detailEvent) return null;

  const { full, time } = formatDate(detailEvent.start_time);
  const endTime = detailEvent.end_time
    ? formatDate(detailEvent.end_time).time
    : null;
  const attendees = detailEvent.attendees ?? [];
  const visibleAvatars = attendees.slice(0, 3);

  const isgoing = rsvpStatus === "going";
  const isPending = rsvpStatus === "pending";
  const now = Date.now();
  const eventStartsAt = new Date(detailEvent.start_time);
  const eventEndsAt = detailEvent.end_time
    ? new Date(detailEvent.end_time)
    : null;
  const isPastEvent = eventStartsAt.getTime() < now;
  const isEventInProgress =
    eventStartsAt.getTime() <= now &&
    (!eventEndsAt || eventEndsAt.getTime() > now);

  // Public community → everyone can RSVP.
  // Private community → only if already a member OR just got accepted via the drawer.
  const canJoin =
    communityIsPublic ||
    !!userCommunityRole ||
    communityJoinStatus === "accepted";

  // User hit "join community" from the drawer but it's pending admin approval.
  const awaitingCommunityApproval =
    !communityIsPublic &&
    !userCommunityRole &&
    communityJoinStatus === "pending";

  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="none"
      onRequestClose={handleDismiss}
      statusBarTranslucent
    >
      {/* Backdrop */}
      <Animated.View
        style={[styles.backdrop, { opacity: backdropOpacity }]}
        pointerEvents="box-none"
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={handleDismiss} />
      </Animated.View>

      {/* Sheet */}
      <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]}>
        {/* Drag handle */}
        <View {...panResponder.panHandlers} style={styles.handleArea}>
          <View style={styles.handle} />
        </View>

        <ScrollView
          style={styles.scrollContent}
          contentContainerStyle={styles.scrollContentContainer}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {isEventInProgress && (
            <View style={styles.inProgressTag}>
              <Text style={styles.inProgressTagText}>Event in progress</Text>
            </View>
          )}

          {/* Title */}
          <Text style={styles.eventTitle}>{detailEvent.title}</Text>

          {/* RSVP badge — self-animates on mount with bounce + pulse ring */}
          {isgoing && <RsvpBadge type="going" />}
          {isPending && <RsvpBadge type="pending" />}

          {/* Date & Time */}
          <View style={styles.infoBlock}>
            <View style={styles.infoIconBox}>
              <CalendarDays size={18} color={Colors.primary} strokeWidth={2} />
            </View>
            <View style={styles.infoTexts}>
              <Text style={styles.infoLabel}>Date & Time</Text>
              <Text style={styles.infoValue}>{full}</Text>
              <Text style={styles.infoValueSub}>
                {time}
                {endTime ? ` – ${endTime}` : ""}
              </Text>
            </View>
          </View>

          {/* Location / online */}
          {detailEvent.is_online ? (
            <View style={styles.infoBlock}>
              <View style={styles.infoIconBox}>
                <MapPin size={18} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.infoTexts}>
                <Text style={styles.infoLabel}>Online event</Text>
                {!!detailEvent.meeting_url && (
                  <Text style={styles.infoValue} numberOfLines={1}>
                    {detailEvent.meeting_url}
                  </Text>
                )}
              </View>
            </View>
          ) : !!detailEvent.location ? (
            <View style={styles.infoBlock}>
              <View style={styles.infoIconBox}>
                <MapPin size={18} color={Colors.primary} strokeWidth={2} />
              </View>
              <View style={styles.infoTexts}>
                <Text style={styles.infoLabel}>Location</Text>
                <Text style={styles.infoValue}>{detailEvent.location}</Text>
              </View>
            </View>
          ) : null}

          {/* Description */}
          {!!detailEvent.description && (
            <>
              <View style={styles.divider} />
              <View style={styles.descBlock}>
                <Text style={styles.sectionLabel}>About this event</Text>
                <Text style={styles.descText}>{detailEvent.description}</Text>
              </View>
            </>
          )}

          {/* Attendees */}
          {attendeeCount > 0 && (
            <>
              <View style={styles.divider} />
              <View style={styles.attendeesBlock}>
                <Text style={styles.sectionLabel}>Who&apos;s going</Text>
                {visibleAvatars.length > 0 && (
                  <View style={styles.avatarsRow}>
                    {visibleAvatars.map((a, i) => (
                      <AttendeeAvatar key={a.id} attendee={a} index={i} />
                    ))}
                  </View>
                )}
                <Animated.Text
                  style={[
                    styles.attendeeCountText,
                    { transform: [{ scale: countBounce }] },
                  ]}
                >
                  {attendeeCount.toLocaleString()}{" "}
                  {attendeeCount === 1 ? "person" : "people"} going
                </Animated.Text>
              </View>
            </>
          )}

          <View style={{ height: 110 }} />
        </ScrollView>

        {/* Fixed footer */}
        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, 20) },
          ]}
        >
          {/* Particle burst layer */}
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {particles.map((p, i) => (
              <Animated.View
                key={i}
                style={[
                  styles.particle,
                  {
                    backgroundColor:
                      PARTICLE_COLORS[i % PARTICLE_COLORS.length],
                  },
                  {
                    opacity: p.opacity,
                    transform: [
                      { translateX: p.x },
                      { translateY: p.y },
                      { scale: p.scale },
                    ],
                  },
                ]}
              />
            ))}
          </View>

          {/* Animated button slot */}
          <Animated.View
            style={[
              styles.footerButtonWrap,
              {
                opacity: footerFade,
                transform: [{ translateY: footerSlideY }],
              },
            ]}
          >
            {isPastEvent ? (
              <TouchableOpacity
                style={styles.fullShareButton}
                activeOpacity={0.8}
                onPress={handleShare}
              >
                <Share2 size={20} color={Colors.dark} strokeWidth={2} />
                <Text style={styles.fullShareButtonText}>Share Event</Text>
              </TouchableOpacity>
            ) : detailEvent.rsvp_mode === "external" && detailEvent.rsvp_url ? (
              <Button
                label={detailEvent.rsvp_label?.trim() || "RSVP"}
                variant="default"
                icon={<ExternalLink size={18} color="#fff" strokeWidth={2.4} />}
                onPress={() => void openExternalRsvp(detailEvent.rsvp_url!)}
              />
            ) : detailEvent.rsvp_mode === "none" ? (
              <View style={styles.noRsvpPill}>
                <Text style={styles.noRsvpText}>No RSVP needed — just show up</Text>
              </View>
            ) : isgoing ? (
              <Button
                label="Leave Event"
                variant="destructive"
                onPress={openLeaveConfirm}
                loading={actionLoading}
              />
            ) : isPending ? (
              <Button
                label="Cancel Request"
                variant="secondary"
                onPress={openLeaveConfirm}
                loading={actionLoading}
              />
            ) : canJoin ? (
              <Button
                label="Join Event"
                variant="default"
                onPress={() => void handleJoin()}
                loading={actionLoading}
              />
            ) : awaitingCommunityApproval ? (
              /* Already requested — waiting for admin */
              <Button
                label="Community request sent — pending approval"
                variant="secondary"
                onPress={() => {}}
              />
            ) : (
              /* Private community — not yet a member, offer to request */
              <Button
                label="Request to Join Community"
                variant="secondary"
                onPress={() => void handleJoinCommunity()}
                loading={communityJoinLoading}
              />
            )}
          </Animated.View>

          {!isPastEvent && (
            <Button
              icon={<Share2 size={20} color={Colors.dark} strokeWidth={2} />}
              variant="outline"
              size="icon"
              onPress={handleShare}
            />
          )}
          {!canManageEvent && token && (
            <Button
              icon={<Flag size={20} color="#DC3545" strokeWidth={2} />}
              variant="outline"
              size="icon"
              onPress={() => setShowEventReportModal(true)}
            />
          )}
          {canManageEvent && (
            <>
              <Button
                icon={<Pencil size={20} color={Colors.dark} strokeWidth={2} />}
                variant="outline"
                size="icon"
                onPress={handleEditEvent}
              />
              <Button
                icon={<Trash2 size={20} color="#fff" strokeWidth={2} />}
                variant="destructive"
                size="icon"
                onPress={openDeleteConfirm}
              />
            </>
          )}
        </View>
      </Animated.View>

      {/* Leave confirm overlay */}
      {leaveConfirmVisible && (
        <View style={styles.confirmBackdrop} pointerEvents="box-none">
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => closeLeaveConfirm()}
          />
          <Animated.View
            style={[
              styles.confirmCard,
              {
                opacity: confirmOpacity,
                transform: [{ scale: confirmScale }],
              },
            ]}
          >
            <Text style={styles.confirmTitle}>
              {isPending ? "Cancel your request?" : "Leave this event?"}
            </Text>
            <Text style={styles.confirmBody}>
              {isPending
                ? "Your request to attend will be withdrawn. You can request to join again later."
                : "You'll be removed from the attendee list. You can always rejoin later."}
            </Text>

            <View style={styles.confirmActions}>
              <View style={styles.confirmActionsButton}>
                <Button
                  label="Keep spot"
                  variant="outline"
                  onPress={() => closeLeaveConfirm()}
                />
              </View>
              <View style={styles.confirmActionsButton}>
              <Button
                label={isPending ? "Cancel request" : "Leave event"}
                variant="destructive"
                onPress={() =>
                  closeLeaveConfirm(() => {
                    void handleLeave();
                  })
                }
              />
              </View>
            </View>
          </Animated.View>
        </View>
      )}

      {/* Delete event confirm overlay */}
      {deleteConfirmVisible && (
        <View style={styles.deleteModalBackdrop} pointerEvents="box-none">
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!deleteLoading) closeDeleteConfirm();
            }}
          />
          <Animated.View
            style={[
              styles.deleteModalCard,
              {
                opacity: confirmOpacity,
                transform: [{ scale: confirmScale }],
              },
            ]}
          >
            <Text style={styles.deleteModalTitle}>Delete Event?</Text>
            <Text style={styles.deleteModalBody}>
              This will permanently delete{" "}
              <Text style={styles.deleteModalStrong}>{detailEvent.title}</Text>.
              This action can't be undone.
            </Text>

            <View style={styles.deleteModalActions}>
              <View style={styles.deleteModalActionCell}>
                <Button
                  label="Keep"
                  variant="secondary"
                  fullWidth
                  onPress={() => closeDeleteConfirm()}
                  disabled={deleteLoading}
                />
              </View>
              <View style={styles.deleteModalActionCell}>
                <Button
                  label="Delete"
                  variant="destructive"
                  fullWidth
                  onPress={() => void handleDeleteEvent()}
                  disabled={deleteLoading}
                  loading={deleteLoading}
                />
              </View>
            </View>
          </Animated.View>
        </View>
      )}

      <ShareToFriendsSheet
        visible={shareSheetOpen}
        attachment={
          shareSheetOpen && detailEvent
            ? { kind: "event", event: detailEvent, communityId }
            : null
        }
        token={token}
        navigation={navigation as unknown as NavigationProp<ParamListBase>}
        onClose={() => setShareSheetOpen(false)}
        // Once the user actually shares the event (picks a friend / heads to
        // their inbox), close the drawer too so it isn't sitting open behind
        // the chat thread when they come back.
        onShared={() => {
          setShareSheetOpen(false);
          onClose();
        }}
      />

      {detailEvent && (
        <ReportConfirmModal
          visible={showEventReportModal}
          onClose={() => setShowEventReportModal(false)}
          contentType="event"
          contentId={detailEvent.id}
          contentLabel="Event"
        />
      )}
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  confirmActionsButton: {
    flex: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "85%",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 24,
  },
  handleArea: {
    alignItems: "center",
    paddingTop: 12,
    paddingBottom: 8,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#D0D0D0",
  },
  scrollContent: { flex: 1 },
  scrollContentContainer: {
    paddingHorizontal: 24,
    paddingTop: 8,
  },
  eventTitle: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 22,
    color: Colors.dark,
    marginBottom: 12,
    lineHeight: 28,
  },
  inProgressTag: {
    alignSelf: "flex-start",
    borderRadius: 999,
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 10,
  },
  inProgressTagText: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 12,
    color: "#92400E",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  // ── Info blocks ─────────────────────────────────────────────────────────
  infoBlock: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    marginBottom: 16,
  },
  infoIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.primary + "14",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  infoTexts: {
    flex: 1,
    justifyContent: "center",
    paddingTop: 2,
  },
  infoLabel: {
    fontFamily: Fonts.instrument.semiBold,
    fontSize: 11,
    color: "#AAA",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  infoValue: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 15,
    color: Colors.dark,
  },
  infoValueSub: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    color: "#666",
    marginTop: 1,
  },
  divider: {
    height: 1,
    backgroundColor: "#F0F0F0",
    marginVertical: 16,
  },
  descBlock: { gap: 8 },
  sectionLabel: {
    fontFamily: Fonts.instrument.semiBold,
    fontSize: 11,
    color: "#AAA",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  descText: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    color: Colors.dark,
    lineHeight: 22,
  },
  // ── Attendees ───────────────────────────────────────────────────────────
  attendeesBlock: { gap: 10 },
  avatarsRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatarCircle: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#fff",
    overflow: "hidden",
  },
  avatarOverlap: { marginLeft: -10 },
  avatarImage: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
  },
  avatarInitial: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 16,
    color: "#fff",
  },
  attendeeCountText: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 14,
    color: "#666",
  },
  // ── Footer ──────────────────────────────────────────────────────────────
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 16,
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#F0F0F0",
    overflow: "visible",
  },
  footerButtonWrap: { flex: 1 },
  particle: {
    position: "absolute",
    width: 11,
    height: 11,
    borderRadius: 6,
    left: "40%",
    top: "35%",
  },
  shareButton: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: "#F2F2F2",
    alignItems: "center",
    justifyContent: "center",
  },
  fullShareButton: {
    height: 52,
    borderRadius: 16,
    backgroundColor: "#F2F2F2",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  fullShareButtonText: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 16,
    color: Colors.dark,
  },
  noRsvpPill: {
    height: 52,
    borderRadius: 14,
    backgroundColor: "#F1F1F1",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  noRsvpText: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 14,
    color: "#6B6B6B",
  },
  deleteEventButton: {
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  lockedButton: {
    flex: 1,
    height: 52,
    borderRadius: 16,
    backgroundColor: "#F2F2F2",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#E0E0E0",
    borderStyle: "dashed",
  },
  lockedButtonText: {
    fontFamily: Fonts.gabarito.medium,
    fontSize: 15,
    color: "#999",
  },
  // ── Leave confirm ────────────────────────────────────────────────────────
  confirmBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  confirmCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 24,
    padding: 28,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 20,
  },
  confirmTitle: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 20,
    color: Colors.dark,
    textAlign: "center",
    marginBottom: 8,
  },
  confirmBody: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    color: "#666",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 24,
  },
  confirmStrong: {
    fontFamily: Fonts.instrument.semiBold,
    color: Colors.dark,
  },
  confirmActions: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  deleteModalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  deleteModalCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 24,
    gap: 12,
  },
  deleteModalTitle: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 20,
    color: Colors.dark,
    textAlign: "center",
  },
  deleteModalBody: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    color: "#555",
    textAlign: "center",
    lineHeight: 22,
  },
  deleteModalStrong: {
    fontFamily: Fonts.instrument.medium,
    color: Colors.dark,
  },
  deleteModalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  deleteModalActionCell: {
    flex: 1,
  },
});
