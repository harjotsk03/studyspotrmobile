import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Button from "./Button";
import { Colors } from "../constants/Colors";
import { Fonts } from "../constants/Fonts";

type Props = {
  visible: boolean;
  title: string;
  message: string;
  /** Stacked buttons, top to bottom. */
  actions: { label: string; variant?: "default" | "secondary" | "outline" | "accent"; onPress: () => void }[];
  onCancel: () => void;
};

/** Multi-action version of AppAlertModal, same card look as the app's other modals. */
export default function AppConfirmModal({
  visible,
  title,
  message,
  actions,
  onCancel,
}: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.overlay} onPress={onCancel}>
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.body}>{message}</Text>
          <View style={styles.actions}>
            {actions.map((a) => (
              <Button key={a.label} label={a.label} variant={a.variant ?? "default"} fullWidth onPress={a.onPress} />
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 22,
    borderWidth: 1,
    borderColor: "#E8E8E8",
    width: "100%",
  },
  title: {
    fontFamily: Fonts.gabarito.bold,
    fontSize: 22,
    color: Colors.dark,
    marginBottom: 12,
  },
  body: {
    fontFamily: Fonts.instrument.regular,
    fontSize: 15,
    color: Colors.dark,
    lineHeight: 22,
  },
  actions: {
    gap: 10,
    marginTop: 20,
  },
});
