import { Pressable, StyleSheet, Text, View } from "react-native";
import { useNavigation, type NavigationProp, type ParamListBase } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Menu, MessageCircle } from "lucide-react-native";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";
import { useAuth } from "../context/AuthContext";
import { useChatUnread } from "../context/ChatUnreadContext";
import { navigateToInboxMessagesList } from "../utils/navigateToInboxChat";
import CreateSunMenu from "./CreateSunMenu";

type TopNavProps = {
  onOpenSettings?: () => void;
};

export default function TopNav({ onOpenSettings }: TopNavProps) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const { token } = useAuth();
  const { unreadChats } = useChatUnread();

  return (
    <View
      style={[styles.container, { paddingTop: insets.top + 8 }]}
    >
      <View style={styles.side}>
        {token ? <CreateSunMenu /> : <View style={styles.iconBtn} />}
      </View>

      <View style={styles.center} />

      <View style={[styles.side, onOpenSettings ? styles.sidePair : undefined]}>
        {token ? (
          <>
            <Pressable
              onPress={() => navigateToInboxMessagesList(navigation)}
              hitSlop={10}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel="Messages"
            >
              <MessageCircle size={26} color={Colors.dark} strokeWidth={2} />
              {unreadChats > 0 ? (
                <View style={styles.msgBadge} pointerEvents="none">
                  <Text style={styles.msgBadgeText}>
                    {unreadChats > 99 ? "99+" : unreadChats}
                  </Text>
                </View>
              ) : null}
            </Pressable>
            {onOpenSettings ? (
              <Pressable
                onPress={onOpenSettings}
                hitSlop={10}
                style={styles.iconBtn}
                accessibilityRole="button"
                accessibilityLabel="Settings"
              >
                <Menu size={26} color={Colors.dark} strokeWidth={2} />
              </Pressable>
            ) : null}
          </>
        ) : (
          <View style={styles.iconBtn} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: Colors.light,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#EEE",
    zIndex: 10,
  },
  side: {
    width: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  sidePair: {
    width: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  center: {
    flex: 1,
    minHeight: 38,
    justifyContent: "center",
  },
  searchHit: {
    flex: 1,
    minHeight: 38,
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  searchHitLabel: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    color: "#C5C9CE",
  },
  searchField: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E6E6E6",
    backgroundColor: "#fff",
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.dark,
    paddingVertical: 0,
    fontFamily: Fonts.instrument.regular,
  },
  msgBadge: {
    position: "absolute",
    top: -4,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: Colors.light,
  },
  msgBadgeText: {
    color: "#fff",
    fontSize: 10,
    lineHeight: 12,
    fontFamily: Fonts.instrument.semiBold,
  },
  iconBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
});
