import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react-native";
import Button from "../components/Button";
import ErrorState from "../components/ErrorState";
import { SkeletonBox } from "../components/Skeleton";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";
import { useAuth } from "../context/AuthContext";
import {
  DETAIL_FRESH_MS,
  isCacheFresh,
  patchMemCache,
  readMemCache,
  writeMemCache,
} from "../utils/diskCache";
import {
  MAX_COMMUNITY_LINKS,
  MAX_LINK_LABEL,
  createCommunityLink,
  deleteCommunityLink,
  fetchCommunityLinks,
  linkHost,
  reorderCommunityLinks,
  updateCommunityLink,
  type CommunityLink,
} from "../utils/communityLinksApi";
import type { CommunityStackParamList } from "./CommunityDetailScreen";

type Props = NativeStackScreenProps<CommunityStackParamList, "CommunityLinks">;

type CachedLinks = { links: CommunityLink[]; canManage: boolean };

export default function CommunityLinksScreen({ route }: Props) {
  const { communityId, communityName, avatarUrl, isAdmin: initialIsAdmin } =
    route.params;
  const navigation =
    useNavigation<NativeStackNavigationProp<CommunityStackParamList>>();
  const insets = useSafeAreaInsets();
  const { token, profile } = useAuth();
  const cacheUserId = profile?.userProfile?.id;
  const cacheName = `links:${communityId}`;

  const cached = useMemo(
    () => readMemCache<CachedLinks>(cacheUserId, cacheName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const countRef = useRef(cached?.links.length ?? 0);
  const pendingFreshWriteRef = useRef(false);

  const [links, setLinks] = useState<CommunityLink[]>(cached?.links ?? []);
  const [canManage, setCanManage] = useState(
    cached?.canManage ?? initialIsAdmin,
  );
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editor modal: `editing === null` + `editorOpen` means "add".
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<CommunityLink | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [urlDraft, setUrlDraft] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CommunityLink | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (!token) return;
      if (isRefresh) setRefreshing(true);
      else if (countRef.current === 0 && !cached) setLoading(true);
      setError(null);
      try {
        const res = await fetchCommunityLinks(token, communityId);
        countRef.current = res.links.length;
        pendingFreshWriteRef.current = true;
        setLinks(res.links);
        setCanManage(res.canManage);
      } catch (e) {
        if (countRef.current === 0) {
          setError(e instanceof Error ? e.message : "Could not load links.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, communityId, cached],
  );

  useEffect(() => {
    if (cached && isCacheFresh(cacheUserId, cacheName, DETAIL_FRESH_MS)) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, communityId]);

  // Fresh data resets the cache clock; local edits only update the value.
  useEffect(() => {
    if (!cached && !pendingFreshWriteRef.current) return;
    const value: CachedLinks = { links, canManage };
    if (pendingFreshWriteRef.current) {
      pendingFreshWriteRef.current = false;
      writeMemCache(cacheUserId, cacheName, value);
    } else {
      patchMemCache(cacheUserId, cacheName, value);
    }
  }, [links, canManage, cacheUserId, cacheName, cached]);

  const openLink = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      // Nothing sensible to do if the OS can't open it.
    }
  }, []);

  function openAdd() {
    setEditing(null);
    setLabelDraft("");
    setUrlDraft("");
    setFormError("");
    setEditorOpen(true);
  }

  function openEdit(link: CommunityLink) {
    setEditing(link);
    setLabelDraft(link.label);
    setUrlDraft(link.url);
    setFormError("");
    setEditorOpen(true);
  }

  async function handleSave() {
    if (!token || saving) return;
    const label = labelDraft.trim();
    const url = urlDraft.trim();
    if (!label) return setFormError("Add a label for the button.");
    if (!url) return setFormError("Paste the link this button should open.");

    setSaving(true);
    setFormError("");
    try {
      if (editing) {
        const updated = await updateCommunityLink(
          token,
          communityId,
          editing.id,
          { label, url },
        );
        setLinks((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      } else {
        const created = await createCommunityLink(token, communityId, {
          label,
          url,
        });
        countRef.current += 1;
        setLinks((prev) => [...prev, created]);
      }
      setEditorOpen(false);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Could not save link.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!token || !deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteCommunityLink(token, communityId, deleteTarget.id);
      countRef.current = Math.max(0, countRef.current - 1);
      setLinks((prev) => prev.filter((l) => l.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (e) {
      setDeleteTarget(null);
      setError(e instanceof Error ? e.message : "Could not delete link.");
    } finally {
      setDeleting(false);
    }
  }

  async function move(index: number, dir: -1 | 1) {
    if (!token) return;
    const target = index + dir;
    if (target < 0 || target >= links.length) return;
    const previous = links;
    const next = [...links];
    [next[index], next[target]] = [next[target], next[index]];
    setLinks(next); // optimistic
    try {
      await reorderCommunityLinks(
        token,
        communityId,
        next.map((l) => l.id),
      );
    } catch {
      setLinks(previous);
    }
  }

  const atLimit = links.length >= MAX_COMMUNITY_LINKS;

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.iconButton}
          activeOpacity={0.7}
          accessibilityLabel="Back"
        >
          <ArrowLeft size={22} color={Colors.dark} strokeWidth={2.2} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Links</Text>
        <View style={styles.iconButton} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            tintColor={Colors.primary}
          />
        }
      >
        <View style={styles.profile}>
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Text style={styles.avatarInitial}>
                {communityName.charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <Text style={styles.communityName} numberOfLines={2}>
            {communityName}
          </Text>
          <Text style={styles.tagline}>Important links from this community</Text>
        </View>

        {loading ? (
          <View style={styles.list}>
            {[0, 1, 2].map((i) => (
              <SkeletonBox key={i} height={58} radius={16} />
            ))}
          </View>
        ) : error && links.length === 0 ? (
          <ErrorState error={error} onRetry={() => load(true)} />
        ) : links.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Link2 size={26} color={Colors.dark} strokeWidth={1.8} />
            </View>
            <Text style={styles.emptyTitle}>No links yet</Text>
            <Text style={styles.emptyBody}>
              {canManage
                ? "Add a Discord invite, website, group chat or anything members should find fast."
                : "This community hasn't added any links yet."}
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {links.map((link, index) => (
              <View key={link.id}>
                <Pressable
                  onPress={() => void openLink(link.url)}
                  style={({ pressed }) => [
                    styles.linkButton,
                    pressed && styles.linkButtonPressed,
                  ]}
                  accessibilityRole="link"
                  accessibilityLabel={`${link.label}, opens ${linkHost(link.url)}`}
                >
                  <View style={styles.linkTextWrap}>
                    <Text style={styles.linkLabel} numberOfLines={1}>
                      {link.label}
                    </Text>
                    <Text style={styles.linkHost} numberOfLines={1}>
                      {linkHost(link.url)}
                    </Text>
                  </View>
                  <ExternalLink size={18} color="#8A8A8A" strokeWidth={2} />
                </Pressable>

                {canManage ? (
                  <View style={styles.manageRow}>
                    <Pressable
                      onPress={() => void move(index, -1)}
                      disabled={index === 0}
                      hitSlop={6}
                      style={[styles.manageBtn, index === 0 && styles.disabled]}
                      accessibilityLabel="Move up"
                    >
                      <ArrowUp size={16} color={Colors.dark} strokeWidth={2.2} />
                    </Pressable>
                    <Pressable
                      onPress={() => void move(index, 1)}
                      disabled={index === links.length - 1}
                      hitSlop={6}
                      style={[
                        styles.manageBtn,
                        index === links.length - 1 && styles.disabled,
                      ]}
                      accessibilityLabel="Move down"
                    >
                      <ArrowDown size={16} color={Colors.dark} strokeWidth={2.2} />
                    </Pressable>
                    <View style={{ flex: 1 }} />
                    <Pressable
                      onPress={() => openEdit(link)}
                      hitSlop={6}
                      style={styles.manageBtn}
                      accessibilityLabel="Edit link"
                    >
                      <Pencil size={16} color={Colors.dark} strokeWidth={2.2} />
                    </Pressable>
                    <Pressable
                      onPress={() => setDeleteTarget(link)}
                      hitSlop={6}
                      style={styles.manageBtn}
                      accessibilityLabel="Delete link"
                    >
                      <Trash2 size={16} color="#DC2626" strokeWidth={2.2} />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        )}

        {canManage && !loading ? (
          <View style={styles.addWrap}>
            <Button
              label={atLimit ? `Link limit reached (${MAX_COMMUNITY_LINKS})` : "Add link"}
              variant="default"
              fullWidth
              icon={atLimit ? undefined : <Plus size={18} color="#fff" strokeWidth={2.5} />}
              disabled={atLimit}
              onPress={openAdd}
            />
          </View>
        ) : null}
      </ScrollView>

      {/* Add / edit */}
      <Modal
        visible={editorOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!saving) setEditorOpen(false);
        }}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <Pressable
            style={styles.backdrop}
            onPress={() => !saving && setEditorOpen(false)}
          >
            <Pressable style={styles.card} onPress={() => {}}>
              <Text style={styles.cardTitle}>
                {editing ? "Edit Link" : "Add Link"}
              </Text>

              <Text style={styles.fieldLabel}>Button label</Text>
              <TextInput
                value={labelDraft}
                onChangeText={setLabelDraft}
                placeholder="e.g. Join our Discord"
                placeholderTextColor="#9A9A9A"
                maxLength={MAX_LINK_LABEL}
                style={styles.input}
                autoFocus
                returnKeyType="next"
                selectionColor={Colors.primary}
              />

              <Text style={styles.fieldLabel}>Link</Text>
              <TextInput
                value={urlDraft}
                onChangeText={setUrlDraft}
                placeholder="https://discord.gg/yourinvite"
                placeholderTextColor="#9A9A9A"
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="done"
                onSubmitEditing={() => void handleSave()}
                selectionColor={Colors.primary}
              />

              {formError ? (
                <Text style={styles.formError}>{formError}</Text>
              ) : null}

              <View style={styles.actions}>
                <View style={styles.cell}>
                  <Button
                    label="Cancel"
                    variant="outline"
                    fullWidth
                    disabled={saving}
                    onPress={() => setEditorOpen(false)}
                  />
                </View>
                <View style={styles.cell}>
                  <Button
                    label={editing ? "Save" : "Add"}
                    variant="default"
                    fullWidth
                    loading={saving}
                    disabled={saving}
                    onPress={() => void handleSave()}
                  />
                </View>
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delete confirm */}
      <Modal
        visible={deleteTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => !deleting && setDeleteTarget(null)}
        >
          <Pressable style={styles.card} onPress={() => {}}>
            <Text style={[styles.cardTitle, styles.center]}>Delete Link?</Text>
            <Text style={styles.confirmBody}>
              “{deleteTarget?.label}” will be removed for everyone in the
              community.
            </Text>
            <View style={styles.actions}>
              <View style={styles.cell}>
                <Button
                  label="Keep"
                  variant="outline"
                  fullWidth
                  disabled={deleting}
                  onPress={() => setDeleteTarget(null)}
                />
              </View>
              <View style={styles.cell}>
                <Button
                  label="Delete"
                  variant="destructive"
                  fullWidth
                  loading={deleting}
                  disabled={deleting}
                  onPress={() => void handleDelete()}
                />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.light },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 18,
    color: Colors.dark,
  },
  content: { paddingHorizontal: 20 },
  profile: { alignItems: "center", paddingTop: 8, paddingBottom: 28 },
  avatar: { width: 88, height: 88, borderRadius: 44, marginBottom: 14 },
  avatarFallback: {
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 36,
    color: "#fff",
  },
  communityName: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 22,
    color: Colors.dark,
    textAlign: "center",
  },
  tagline: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    color: "#7A7A7A",
    marginTop: 4,
  },
  list: { gap: 12 },
  linkButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E8E8E8",
    paddingHorizontal: 18,
    paddingVertical: 14,
    minHeight: 58,
  },
  linkButtonPressed: { opacity: 0.75, transform: [{ scale: 0.985 }] },
  linkTextWrap: { flex: 1 },
  linkLabel: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 16,
    color: Colors.dark,
  },
  linkHost: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 13,
    color: "#8A8A8A",
    marginTop: 2,
  },
  manageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
    paddingHorizontal: 4,
  },
  manageBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#EDEDED",
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.35 },
  addWrap: { marginTop: 24 },
  empty: { alignItems: "center", paddingVertical: 28, paddingHorizontal: 12 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#EDEDED",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 18,
    color: Colors.dark,
    marginBottom: 6,
  },
  emptyBody: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 14,
    lineHeight: 21,
    color: "#6B6B6B",
    textAlign: "center",
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  card: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 24,
    gap: 10,
  },
  cardTitle: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 20,
    color: Colors.dark,
    marginBottom: 4,
  },
  center: { textAlign: "center" },
  confirmBody: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    lineHeight: 22,
    color: "#555",
    textAlign: "center",
  },
  fieldLabel: {
    fontFamily: Fonts.instrument.medium,
    fontSize: 13,
    color: "#6B6B6B",
    marginTop: 4,
  },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#E6E6E6",
    backgroundColor: "#FAFAFA",
    paddingHorizontal: 14,
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    color: Colors.dark,
  },
  formError: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 13,
    color: "#DC2626",
  },
  actions: { flexDirection: "row", gap: 10, marginTop: 10 },
  cell: { flex: 1 },
});
