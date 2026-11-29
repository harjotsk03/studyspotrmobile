import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { RefreshCw, ServerCrash, WifiOff } from "lucide-react-native";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";
import { friendlyError } from "../utils/friendlyError";

type Props = {
  /** Raw error text; mapped to friendly copy automatically. */
  error?: string | null;
  onRetry?: () => void | Promise<unknown>;
  style?: StyleProp<ViewStyle>;
};

export default function ErrorState({ error, onRetry, style }: Props) {
  const { title, message, offline } = friendlyError(error);
  const [retrying, setRetrying] = useState(false);
  const Icon = offline ? WifiOff : ServerCrash;

  const handleRetry = async () => {
    if (!onRetry || retrying) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <View style={[styles.wrap, style]}>
      <View style={styles.iconCircle}>
        <Icon size={30} color={Colors.dark} strokeWidth={1.8} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      {onRetry ? (
        <Pressable
          onPress={handleRetry}
          disabled={retrying}
          style={({ pressed }) => [
            styles.button,
            pressed && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Try again"
        >
          {retrying ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <RefreshCw size={16} color="#fff" strokeWidth={2.4} />
              <Text style={styles.buttonLabel}>Try again</Text>
            </>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 36,
    paddingVertical: 32,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#EDEDED",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  title: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 20,
    color: Colors.dark,
    textAlign: "center",
    marginBottom: 8,
  },
  message: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    lineHeight: 21,
    color: "#6B6B6B",
    textAlign: "center",
    maxWidth: 290,
  },
  button: {
    marginTop: 24,
    minWidth: 150,
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.dark,
  },
  buttonPressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  buttonLabel: {
    fontFamily: Fonts.gabarito.semiBold,
    fontSize: 15,
    color: "#fff",
  },
});
