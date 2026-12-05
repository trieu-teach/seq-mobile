import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

type Props = {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  showDivider?: boolean;
};

function GoogleLogo() {
  return <Svg accessibilityLabel="Google" width={22} height={22} viewBox="0 0 24 24">
    <Path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.92h5.38a4.6 4.6 0 0 1-2 3.02v2.54h3.24c1.9-1.75 2.98-4.32 2.98-7.41Z" />
    <Path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.36l-3.24-2.54c-.9.6-2.05.96-3.38.96-2.6 0-4.81-1.76-5.6-4.12H3.06v2.62A10 10 0 0 0 12 22Z" />
    <Path fill="#FBBC05" d="M6.4 13.94A6 6 0 0 1 6.09 12c0-.67.12-1.33.31-1.94V7.44H3.06A10 10 0 0 0 2 12c0 1.61.38 3.14 1.06 4.56l3.34-2.62Z" />
    <Path fill="#EA4335" d="M12 5.94c1.47 0 2.79.5 3.82 1.5l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.94 5.44l3.34 2.62c.79-2.36 3-4.12 5.6-4.12Z" />
  </Svg>;
}

export function GoogleAuthButton({ disabled = false, label, onPress, showDivider = true }: Props) {
  return <View style={styles.section}>
    {showDivider ? <View style={styles.divider}><View style={styles.line}/><Text style={styles.or}>HOẶC</Text><View style={styles.line}/></View> : null}
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={styles.logo}><GoogleLogo /></View>
      <Text style={styles.label}>{label}</Text>
      <Text aria-hidden style={styles.arrow}>›</Text>
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  section:{marginTop:14},
  divider:{flexDirection:'row',alignItems:'center',gap:12,marginBottom:13},
  line:{height:1,flex:1,backgroundColor:'#D8DED8'},
  or:{color:'#77847D',fontSize:9,fontWeight:'900',letterSpacing:1.4},
  button:{height:58,borderRadius:17,borderWidth:1.5,borderColor:'#D3DBD4',backgroundColor:'#FFFDF8',flexDirection:'row',alignItems:'center',paddingHorizontal:14,shadowColor:'#173C2C',shadowOffset:{width:0,height:6},shadowOpacity:.1,shadowRadius:12,elevation:4},
  logo:{width:38,height:38,borderRadius:12,borderWidth:1,borderColor:'#E4E8E3',backgroundColor:'#FFFFFF',alignItems:'center',justifyContent:'center'},
  label:{flex:1,color:'#1C3327',fontSize:14,fontWeight:'900',textAlign:'center'},
  arrow:{width:38,color:'#2D805B',fontSize:26,lineHeight:28,textAlign:'center'},
  pressed:{transform:[{scale:.985}],backgroundColor:'#F5F8F3',borderColor:'#AFC2B4'},
  disabled:{opacity:.55},
});
