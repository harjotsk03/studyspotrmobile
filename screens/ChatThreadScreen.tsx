import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Modal,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Camera, Image as ImageIcon, Send, X } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import { Image as ExpoImage } from "expo-image";
import ChatPhoto from "../components/ChatPhoto";
import { encodeImageToken, extractImagesFromBody } from "../utils/chatImages";
import { getUserAvatarColor, getUserInitials } from "../utils/avatar";
import SwipeableMessageRow from "../components/SwipeableMessageRow";
import SharedAttachmentPreview from "../components/SharedAttachmentPreview";
import EventDetailDrawer, {
  type CommunityEvent,
} from "./EventDetailDrawer";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";
import { useAuth } from "../context/AuthContext";
import { useChatUnread } from "../context/ChatUnreadContext";
import type { RootStackParamList } from "../types/navigation";
import {
  chatPeerDisplayName,
  fetchChatMessages,
  markChatConversationRead,
  mergeMessagesDedupeNewestFirst,
  parseChatMessage,
  sendChatMessage,
  uploadChatImage,
  type ChatMessage,
} from "../utils/chatApi";
import {
  encodeShareToken,
  encodeReplyToken,
  extractReplyFromBody,
  extractShareFromBody,
  type SharedAttachmentRef,
} from "../utils/messageShare";

/** Per-user / per-conversation cache key for the most recent messages. */
const THREAD_CACHE_PREFIX = "chat:thread:";
/** Cap the persisted slice so we don't store unbounded history on disk. */
const THREAD_CACHE_LIMIT = 60;

function threadCacheKey(userId: string, conversationId: string) {
  return `${THREAD_CACHE_PREFIX}${userId}:${conversationId}`;
}
import {
  emitJoinConversation,
  emitLeaveConversation,
  getOrCreateChatSocket,
} from "../utils/chatSocket";

type Props = NativeStackScreenProps<RootStackParamList, "ChatThread">;

const LIVE_TAG = "[chat/live]";

function logThread(...args: unknown[]) {
  console.log(LIVE_TAG, "[thread]", ...args);
}

function formatMessageTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function ChatThreadScreen({ navigation, route }: Props) {
  const { conversationId, peer } = route.params;

  const { token, profile } = useAuth();
  const insets = useSafeAreaInsets();
  const { refreshChatUnread } = useChatUnread();
  const myId = profile?.userProfile?.id ?? "";

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  /** True only until the disk cache for this thread has been read. Used to
   * avoid flashing an empty state at users who actually have prior messages
   * cached locally. */
  const [hydrated, setHydrated] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [draft, setDraft] = useState("");
  /** Message being replied to (set by swiping a message to the right). */
  const [replyTo, setReplyTo] = useState<{ name: string; text: string } | null>(
    null,
  );
  const inputRef = useRef<any>(null);
  /** Shared left-swipe offset so every message reveals its time together. */
  const [listScrollEnabled, setListScrollEnabled] = useState(true);
  const timeX = useRef(new Animated.Value(0)).current;
  /** When a draft message arrives via route params with a share token (post
   * or spot), we split it: the human-readable caption goes into `draft`
   * (editable) and the parsed ref lives here so we can render a pinned
   * preview card above the input — and re-attach the token at send time. */
  const [attachedShare, setAttachedShare] =
    useState<SharedAttachmentRef | null>(null);
  const [socketJoinError, setSocketJoinError] = useState<string | null>(null);
  /** Local drawer state for taps on shared-event preview cards. Owned here
   * (not inside `SharedAttachmentPreview`) so we render exactly one drawer
   * per thread and avoid a circular import between the preview and drawer. */
  const [openEventDrawer, setOpenEventDrawer] = useState<{
    event: CommunityEvent;
    communityId: string;
  } | null>(null);

  const handleOpenSharedEvent = useCallback(
    (event: CommunityEvent, communityId: string) => {
      setOpenEventDrawer({ event, communityId });
    },
    [],
  );

  const handleCloseSharedEvent = useCallback(() => {
    setOpenEventDrawer(null);
  }, []);

  const listRef = useRef<FlatList<ChatMessage>>(null);
  const loadingOlderRef = useRef(false);
  /** Latest `draftMessage` route param we've already consumed. Used to
   * avoid re-applying the same draft on every re-render (without needing
   * to dispatch a stale `setParams` action that React Navigation rejects
   * mid-transition with "SET_PARAMS … not handled by any navigator"). */
  const consumedDraftRef = useRef<string | null>(null);
  /** Live snapshot of the current message count — read inside callbacks so we
   * can decide whether to surface load errors without making those callbacks
   * depend on `messages.length` (which would re-fetch on every new message). */
  const messageCountRef = useRef(0);
  useEffect(() => {
    messageCountRef.current = messages.length;
  }, [messages.length]);
  const cacheKey = myId ? threadCacheKey(myId, conversationId) : null;

  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboardOpen(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardOpen(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const title = chatPeerDisplayName(peer);
  const peerUsername =
    typeof peer?.username === "string" && peer.username.trim()
      ? `@${peer.username.trim().replace(/^@/, "")}`
      : "";
  const peerPhoto =
    typeof peer?.profile_photo === "string" && peer.profile_photo.trim()
      ? encodeURI(peer.profile_photo.trim())
      : "";
  const peerAvatarUser = {
    id: peer?.id,
    first_name: peer?.first_name ?? undefined,
    last_name: peer?.last_name ?? undefined,
    username: peer?.username ?? undefined,
    name: title,
  };
  const openPeerProfile = () => {
    if (peer?.id) navigation.navigate("PublicProfile", { userId: peer.id });
  };

  /** Hydrate from disk on mount / when the conversation changes. We do this
   * in an effect (not on first render) so the disk read is non-blocking. */
  useEffect(() => {
    let cancelled = false;
    if (!cacheKey) {
      setMessages([]);
      setHydrated(true);
      return;
    }
    setHydrated(false);
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(cacheKey);
        if (cancelled) return;
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            setMessages(parsed as ChatMessage[]);
          }
        }
      } catch {
        /* corrupt cache — ignore */
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cacheKey]);

  /** Background refresh — never blocks the UI. Merges into whatever's already
   * on screen from the cache so we don't lose / re-flicker rendered bubbles. */
  const loadInitial = useCallback(async () => {
    if (!token) return;
    try {
      const page = await fetchChatMessages(token, conversationId, {
        limit: 40,
      });
      setMessages((prev) => mergeMessagesDedupeNewestFirst(prev, page.messages));
      setNextCursor(page.next_cursor);
    } catch (e) {
      // Only nag the user if we had nothing cached to fall back on.
      if (messageCountRef.current === 0) {
        Alert.alert(
          "Error",
          e instanceof Error ? e.message : "Could not load messages.",
        );
      }
    }
  }, [token, conversationId]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  /** Persist whatever we've got on screen (capped) for the next visit. */
  useEffect(() => {
    if (!cacheKey || !hydrated) return;
    const slice = messages.filter((m) => !m.pending).slice(0, THREAD_CACHE_LIMIT);
    AsyncStorage.setItem(cacheKey, JSON.stringify(slice)).catch(() => {
      /* best-effort write */
    });
  }, [cacheKey, hydrated, messages]);

  useLayoutEffect(() => {
    const dm = route.params.draftMessage;
    if (typeof dm !== "string" || !dm.trim()) return;
    // The same `dm` may stick around in route.params across re-renders
    // (we deliberately don't try to `setParams` it back to undefined —
    // doing so during a tab→nested-stack transition produces a noisy
    // "SET_PARAMS … not handled" warning in React Navigation 7). Tracking
    // the consumed value here gives us idempotency without the dispatch.
    if (consumedDraftRef.current === dm) return;
    consumedDraftRef.current = dm;

    const { ref, text } = extractShareFromBody(dm);
    if (ref) {
      setAttachedShare(ref);
      setDraft(text);
    } else {
      setDraft(dm.trim());
    }
  }, [conversationId, route.params.draftMessage]);

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      void markChatConversationRead(token, conversationId)
        .then(() => refreshChatUnread())
        .catch(() => {
          //
        });
      return () => {
        void markChatConversationRead(token, conversationId)
          .then(() => refreshChatUnread())
          .catch(() => {
            //
          });
      };
    }, [token, conversationId, refreshChatUnread]),
  );

  useEffect(() => {
    if (!token) {
      logThread("socket effect skip: no token");
      return;
    }

    logThread("socket effect mount", {
      conversationId,
      conversationIdLen: conversationId.length,
    });

    const socket = getOrCreateChatSocket(token);

    const join = () => {
      logThread("join requested", {
        alreadyConnected: socket.connected,
        socketId: socket.id,
      });
      emitJoinConversation(socket, conversationId, (ack) => {
        logThread("join ack handled in UI", ack);
        if (!ack.ok) {
          setSocketJoinError(ack.error ?? "Could not join live chat.");
        } else {
          setSocketJoinError(null);
        }
      });
    };

    const onNew = (payload: unknown) => {
      logThread("message:new received", {
        payloadType: payload === null ? "null" : typeof payload,
        payloadPreview:
          payload && typeof payload === "object"
            ? JSON.stringify(payload).slice(0, 280)
            : String(payload).slice(0, 120),
      });
      const msg = parseChatMessage(payload);
      if (!msg) {
        console.warn(LIVE_TAG, "[thread] message:new parse failed");
        return;
      }
      if (msg.conversation_id !== conversationId) {
        logThread("message:new ignored (different conversation)", {
          msgConversationId: msg.conversation_id,
          screenConversationId: conversationId,
        });
        return;
      }
      logThread("message:new applied", { id: msg.id, sender_id: msg.sender_id });
      setMessages((prev) => mergeMessagesDedupeNewestFirst(prev, [msg]));
    };

    socket.on("message:new", onNew);
    if (socket.connected) {
      logThread("socket already connected → join now");
      join();
    } else {
      logThread("socket not connected → join on connect");
      socket.once("connect", join);
    }

    return () => {
      logThread("socket effect cleanup / leave room", { conversationId });
      socket.off("message:new", onNew);
      socket.off("connect", join);
      emitLeaveConversation(socket, conversationId);
    };
  }, [token, conversationId]);

  const loadOlder = useCallback(async () => {
    if (!token || !nextCursor || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const page = await fetchChatMessages(token, conversationId, {
        limit: 40,
        cursor: nextCursor,
      });
      setMessages((prev) => mergeMessagesDedupeNewestFirst(prev, page.messages));
      setNextCursor(page.next_cursor);
    } catch {
      //
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [token, conversationId, nextCursor]);

  const onSend = useCallback(async () => {
    const text = draft.trim();
    if (!token || sendBusy) return;
    if (!text && !attachedShare) return;

    // Re-attach the share token before sending so the receiver's
    // ChatThreadScreen can parse it back into a preview card.
    const body = attachedShare
      ? text
        ? `${text}\n${encodeShareToken(attachedShare)}`
        : encodeShareToken(attachedShare)
      : text;
    const finalBody = replyTo
      ? `${encodeReplyToken(replyTo)}\n${body}`
      : body;

    setSendBusy(true);
    try {
      const msg = await sendChatMessage(token, conversationId, finalBody);
      setDraft("");
      setReplyTo(null);
      setAttachedShare(null);
      setMessages((prev) => mergeMessagesDedupeNewestFirst(prev, [msg]));
    } catch (e) {
      Alert.alert(
        "Error",
        e instanceof Error ? e.message : "Could not send message.",
      );
    } finally {
      setSendBusy(false);
    }
  }, [token, conversationId, draft, sendBusy, attachedShare, replyTo]);

  // ── Photos ──────────────────────────────────────────────────────────────
  // Picking a photo sends it straight away (like Instagram). It shows in the
  // thread at once with a spinner while it uploads, then swaps for the real one.
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);

  const sendPhoto = useCallback(
    async (source: "camera" | "library") => {
      if (!token || !myId) return;
      const perm =
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          source === "camera" ? "Camera is off" : "Photos are off",
          "Allow access in Settings to send photos.",
        );
        return;
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.75,
      };
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets?.[0];
      if (!asset) return;

      const tempId = `local-${Date.now()}`;
      const reply = replyTo;
      setReplyTo(null);
      setMessages((prev) =>
        mergeMessagesDedupeNewestFirst(prev, [
          {
            id: tempId,
            conversation_id: conversationId,
            sender_id: myId,
            body: "",
            created_at: new Date().toISOString(),
            images: [{ path: "", url: asset.uri }],
            pending: true,
          },
        ]),
      );

      try {
        const path = await uploadChatImage(token, conversationId, asset);
        const body = reply
          ? `${encodeReplyToken(reply)}\n${encodeImageToken(path)}`
          : encodeImageToken(path);
        const msg = await sendChatMessage(token, conversationId, body);
        setMessages((prev) =>
          mergeMessagesDedupeNewestFirst(prev.filter((m) => m.id !== tempId), [msg]),
        );
      } catch (e) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        Alert.alert("Couldn't send photo", e instanceof Error ? e.message : "Try again in a moment.");
      }
    },
    [token, myId, conversationId, replyTo],
  );

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const mine = Boolean(myId && item.sender_id === myId);
    const { reply, rest: restWithImages } = extractReplyFromBody(item.body);
    const { text: rest } = extractImagesFromBody(restWithImages);
    const images = item.images ?? [];
    const { ref, text } = extractShareFromBody(rest);
    const trimmedText = text.trim();
    const hasText = trimmedText.length > 0;
    const timeLabel = formatMessageTime(item.created_at);

    // Layouts:
    //   - Plain message: text bubble with inline timestamp (existing look).
    //   - Share + caption: text bubble (no inline time) → preview card → small
    //     time below the card, hugging the same edge as the bubble.
    //   - Share only: just the preview card with a small time line beneath.

    const startReply = () => {
      const snippet = hasText
        ? trimmedText
        : images.length
          ? images.length === 1 ? "Photo" : `${images.length} photos`
          : ref
            ? `Shared ${ref.kind}`
            : rest;
      setReplyTo({
        name: mine ? "yourself" : chatPeerDisplayName(peer) || "them",
        text: snippet,
      });
      inputRef.current?.focus();
    };

    return (
      <SwipeableMessageRow
        timeLabel={timeLabel}
        mine={mine}
        timeX={timeX}
        onReply={startReply}
        onSwipeActiveChange={(active) => setListScrollEnabled(!active)}
      >
      <View
        style={[styles.msgRow, mine ? styles.msgRowMine : styles.msgRowTheirs]}
      >
        <View
          style={[
            styles.msgStack,
            mine ? styles.msgStackMine : styles.msgStackTheirs,
          ]}
        >
          {reply ? (
            <View
              style={[
                styles.quote,
                mine ? styles.quoteMine : styles.quoteTheirs,
              ]}
            >
              <Text style={styles.quoteName} numberOfLines={1}>
                {reply.name === "yourself" ? "You" : reply.name}
              </Text>
              <Text style={styles.quoteText} numberOfLines={2}>
                {reply.text}
              </Text>
            </View>
          ) : null}

          {images.map((img, i) => (
            <ChatPhoto
              key={`${img.path || "local"}-${i}`}
              url={img.url}
              mine={mine}
              pending={item.pending}
              onPress={setViewerUrl}
            />
          ))}

          {hasText || (!ref && images.length === 0) ? (
            <View
              style={[
                styles.bubble,
                mine ? styles.bubbleMine : styles.bubbleTheirs,
              ]}
            >
              <Text
                style={[
                  styles.msgBody,
                  mine ? styles.msgBodyMine : styles.msgBodyTheirs,
                ]}
              >
                {hasText ? trimmedText : item.body}
              </Text>
            </View>
          ) : null}

          {ref ? (
            <SharedAttachmentPreview
              refData={ref}
              token={token}
              isMine={mine}
              onPressEvent={handleOpenSharedEvent}
            />
          ) : null}

        </View>
      </View>
      </SwipeableMessageRow>
    );
  };

  const canSend =
    !sendBusy && (draft.trim().length > 0 || attachedShare !== null);

  return (
    <Fragment>
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={0}
    >
      <View style={styles.flex}>
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => navigation.goBack()}
            style={styles.iconButton}
          >
            <ArrowLeft size={22} color={Colors.dark} strokeWidth={2.2} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerPeer}
            activeOpacity={0.7}
            onPress={openPeerProfile}
            disabled={!peer?.id}
            accessibilityRole="button"
            accessibilityLabel={`Open ${title}'s profile`}
          >
            <View
              style={[
                styles.headerAvatar,
                { backgroundColor: getUserAvatarColor(peerAvatarUser) },
              ]}
            >
              {peerPhoto ? (
                <Image source={{ uri: peerPhoto }} style={styles.headerAvatarImg} />
              ) : (
                <Text style={styles.headerAvatarLetter}>
                  {getUserInitials(peerAvatarUser)}
                </Text>
              )}
            </View>
            <View style={styles.headerCopy}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              {peerUsername ? (
                <Text style={styles.username} numberOfLines={1}>
                  {peerUsername}
                </Text>
              ) : null}
              {socketJoinError ? (
                <Text style={styles.socketWarn} numberOfLines={1}>
                  Live updates unavailable
                </Text>
              ) : null}
            </View>
          </TouchableOpacity>
        </View>

        <FlatList
          ref={listRef}
          data={messages}
          inverted
          scrollEnabled={listScrollEnabled}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContent}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={Keyboard.dismiss}
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.25}
          ListFooterComponent={
            loadingOlder ? (
              <ActivityIndicator color={Colors.accent} style={styles.topLoader} />
            ) : nextCursor ? (
              <Pressable
                onPress={() => void loadOlder()}
                style={styles.loadMoreWrap}
              >
                <Text style={styles.loadMoreText}>Load older messages</Text>
              </Pressable>
            ) : null
          }
          ListEmptyComponent={
            // Suppress the "no messages" copy until the disk cache has been
            // read so users with prior chats don't see it flash on entry.
            hydrated ? (
              <Text style={styles.empty}>No messages yet. Say hello.</Text>
            ) : null
          }
        />

        {/* Pinned share preview — only when the draft arrived with an
            attached post/spot. Editable caption stays in the input below;
            the actual share token is re-appended at send time. */}
        {attachedShare ? (
          <View style={styles.attachedRow}>
            <View style={styles.attachedCardWrap}>
              <SharedAttachmentPreview
                refData={attachedShare}
                token={token}
                isMine={false}
                onPressEvent={handleOpenSharedEvent}
              />
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => setAttachedShare(null)}
                style={styles.attachedRemoveBtn}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Remove attached share"
              >
                <X size={16} color={Colors.dark} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {replyTo ? (
          <View style={styles.replyBar}>
            <View style={styles.replyBarText}>
              <Text style={styles.replyBarName} numberOfLines={1}>
                Replying to {replyTo.name === "yourself" ? "yourself" : replyTo.name}
              </Text>
              <Text style={styles.replyBarSnippet} numberOfLines={1}>
                {replyTo.text}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setReplyTo(null)}
              hitSlop={10}
              accessibilityLabel="Cancel reply"
            >
              <X size={18} color={Colors.dark} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>
        ) : null}

        <View
          style={[
            styles.composerRow,
            { paddingBottom: keyboardOpen ? 8 : Math.max(insets.bottom, 10) },
          ]}
        >
          <View style={styles.inputPill}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => void sendPhoto("camera")}
              disabled={!token}
              style={styles.cameraBtn}
              accessibilityRole="button"
              accessibilityLabel="Take a photo"
            >
              <Camera size={18} color="#fff" strokeWidth={2.2} />
            </TouchableOpacity>
            <TextInput
              ref={inputRef}
              style={styles.input}
              placeholder={attachedShare ? "Add a message…" : "Message"}
              placeholderTextColor="#999"
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={8000}
              editable={!!token && !sendBusy}
            />
            {canSend || sendBusy ? (
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={!canSend}
                onPress={() => void onSend()}
                style={styles.sendBtn}
                accessibilityLabel="Send"
              >
                {sendBusy ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Send size={18} color="#fff" strokeWidth={2.2} />
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => void sendPhoto("library")}
                disabled={!token}
                style={styles.galleryBtn}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Choose a photo"
              >
                <ImageIcon size={22} color={Colors.dark} strokeWidth={1.9} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>

    {/* Drawer for tapping shared-event preview cards. Rendered as a sibling
        of `KeyboardAvoidingView` (not inside it) so the drawer's Modal +
        Pressables don't interact with the keyboard-avoidance padding —
        which on iOS could silently steal taps on the drawer's RSVP / share
        buttons when no keyboard is open. We pass `communityIsPublic: true`
        as the default — the standalone / community RSVP endpoints enforce
        membership server-side, so the worst case is a clear error rather
        than a wrong UI affordance. */}
    <Modal
      visible={viewerUrl !== null}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => setViewerUrl(null)}
    >
      <Pressable style={styles.viewerBackdrop} onPress={() => setViewerUrl(null)}>
        {viewerUrl ? (
          <ExpoImage source={{ uri: viewerUrl }} style={styles.viewerImage} contentFit="contain" />
        ) : null}
        <TouchableOpacity
          onPress={() => setViewerUrl(null)}
          style={[styles.viewerClose, { top: insets.top + 12 }]}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close photo"
        >
          <X size={20} color={Colors.dark} strokeWidth={2.4} />
        </TouchableOpacity>
      </Pressable>
    </Modal>

    <EventDetailDrawer
      visible={openEventDrawer !== null}
      onClose={handleCloseSharedEvent}
      event={openEventDrawer?.event ?? null}
      communityId={openEventDrawer?.communityId ?? ""}
      token={token}
      communityIsPublic
      onEventDeleted={() => handleCloseSharedEvent()}
      onAttendanceChange={(eventId, newCount, newStatus) => {
        // Keep the cached event in sync so re-rendering the message bubble's
        // preview card (or re-opening the drawer) shows the latest count /
        // status without another network round-trip. We thread the change
        // back through the same primer used at share time.
        setOpenEventDrawer((prev) =>
          prev && prev.event.id === eventId
            ? {
                ...prev,
                event: {
                  ...prev.event,
                  attendee_count: newCount,
                  user_rsvp_status: newStatus,
                },
              }
            : prev,
        );
      }}
    />
    </Fragment>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.light },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    paddingBottom: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#e8e8e8",
    backgroundColor: Colors.light,
  },
  iconButton: {
    alignItems: "center",
    backgroundColor: "transparent",
    borderRadius: 16,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  headerPeer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  headerAvatarImg: { width: 40, height: 40 },
  headerAvatarLetter: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 15,
    color: "#fff",
  },
  headerCopy: { flex: 1, minWidth: 0 },
  username: {
    color: "#8A8F96",
    fontFamily: Fonts.instrument.regular,
    fontSize: 13,
    marginTop: 1,
  },
  title: {
    color: Colors.dark,
    fontFamily: Fonts.gabarito.bold,
    fontSize: 17,
  },
  socketWarn: {
    color: "#c45c00",
    fontFamily: Fonts.instrument.medium,
    fontSize: 11,
    marginTop: 2,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
    flexGrow: 1,
  },
  msgRow: {
    flexDirection: "row",
    marginBottom: 4,
  },
  msgRowMine: { justifyContent: "flex-end" },
  msgRowTheirs: { justifyContent: "flex-start" },
  /** Vertical stack of bubble + attachment preview + timestamp. We let the
   * stack size to its content (max 82%) so single-line messages don't get
   * stretched to the width of attachment cards. */
  msgStack: {
    maxWidth: "82%",
    gap: 0,
  },
  msgStackMine: { alignItems: "flex-end" },
  msgStackTheirs: { alignItems: "flex-start" },
  bubble: {
    maxWidth: "100%",
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bubbleMine: {
    backgroundColor: Colors.primary,
    borderBottomRightRadius: 4,
  },
  bubbleTheirs: {
    backgroundColor: "#fff",
    borderBottomLeftRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#e8e8e8",
  },
  msgBody: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    lineHeight: 21,
  },
  msgBodyMine: { color: "#fff" },
  msgBodyTheirs: { color: Colors.dark },
  msgTime: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 11,
    marginTop: 6,
  },
  msgTimeMine: { color: "rgba(255,255,255,0.85)" },
  msgTimeTheirs: { color: "#888" },
  /** Smaller, lower-contrast timestamp displayed below an attachment card
   * (since the card itself doesn't have room for it). */
  quote: {
    maxWidth: "100%",
    borderLeftWidth: 3,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 3,
    backgroundColor: "rgba(0,0,0,0.05)",
  },
  quoteMine: { borderLeftColor: Colors.primary },
  quoteTheirs: { borderLeftColor: "#bbb" },
  quoteName: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 12,
    color: Colors.dark,
  },
  quoteText: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 13,
    color: "#666",
  },
  replyBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: "#fff",
    borderLeftWidth: 3,
    borderLeftColor: Colors.primary,
  },
  replyBarText: { flex: 1 },
  replyBarName: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 12,
    color: Colors.dark,
  },
  replyBarSnippet: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 13,
    color: "#777",
  },
  msgTimeBelow: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 11,
    color: "#999",
    marginTop: 4,
    paddingHorizontal: 4,
  },
  msgTimeBelowMine: {
    textAlign: "right",
  },
  msgTimeBelowTheirs: {
    textAlign: "left",
  },
  empty: {
    textAlign: "center",
    color: "#888",
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    marginTop: 40,
  },
  topLoader: { marginVertical: 16 },
  loadMoreWrap: { alignItems: "center", paddingVertical: 12 },
  loadMoreText: {
    color: Colors.primary,
    fontFamily: Fonts.instrument.semiBold,
    fontSize: 13,
  },
  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 0,
    backgroundColor: "transparent",
  },
  inputPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: "#fff",
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#dcdcdc",
    paddingLeft: 5,
    paddingRight: 5,
    paddingVertical: 5,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  /** "Pinned" share attachment sitting directly above the input row. The
   * remove button overlaps the top-right corner of the preview so the
   * composer doesn't need an extra horizontal column. */
  attachedRow: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
    backgroundColor: "transparent",
  },
  attachedCardWrap: {
    position: "relative",
    alignSelf: "flex-start",
    paddingTop: 8,
    paddingRight: 8,
  },
  attachedRemoveBtn: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#fff",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#dcdcdc",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  input: {
    flex: 1,
    minHeight: 34,
    maxHeight: 120,
    paddingHorizontal: 12,
    paddingTop: Platform.OS === "ios" ? 8 : 6,
    paddingBottom: Platform.OS === "ios" ? 8 : 6,
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    color: Colors.dark,
  },
  sendBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  cameraBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  galleryBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  viewerBackdrop: {
    flex: 1,
    backgroundColor: "rgba(10,10,10,0.94)",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerImage: {
    width: "100%",
    height: "80%",
  },
  viewerClose: {
    position: "absolute",
    right: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
});
