import { useState } from "react";
import { Button, Image, Text, TextInput, View } from "react-native";
import auth from "@react-native-firebase/auth";

export default function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  return (
    <View>
      <Image source={require("../assets/moon.png")} />
      <Text>잠을 기록하고 습관을 바꿔요</Text>
      <TextInput placeholder="이메일" value={email} onChangeText={setEmail} />
      <TextInput placeholder="비밀번호" value={password} onChangeText={setPassword} secureTextEntry />
      <Button title="로그인" onPress={() => auth().signInWithEmailAndPassword(email, password)} />
    </View>
  );
}
