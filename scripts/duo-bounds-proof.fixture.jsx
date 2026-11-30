// Isolated browser proof, never a Router route or part of the app entry.
// Services are mocked by the runner; this is NOT authenticated acceptance.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Today from '../app/(tabs)/index';
import { useWorkspaceLayout, WorkspaceColumns, WorkspacePanes } from '../components/duo/ResponsiveWorkspace';
import colors from '../constants/colors';

const palette = colors.light;
function Draft() {
  const [text, setText] = useState('');
  useEffect(() => {
    window.proofMounts = (window.proofMounts || 0) + 1;
    return () => { window.proofUnmounts = (window.proofUnmounts || 0) + 1; };
  }, []);
  return <View style={styles.panel}>
    <Text>Isolated shared-pane state-preservation proof</Text>
    <TextInput accessibilityLabel="Proof draft" value={text} onChangeText={setText}
      style={{ borderWidth: 1, borderColor: palette.border, padding: 16 }} />
  </View>;
}
function PaneProof() {
  const { onLayout, regions } = useWorkspaceLayout();
  const [detail, setDetail] = useState(true);
  return <View onLayout={onLayout} style={{ flex: 1, backgroundColor: palette.background }}>
    <WorkspacePanes regions={regions} compactDetail={detail}
      primary={<View style={styles.panel}><Text>Existing list pane</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Open proof draft" onPress={() => setDetail(true)}>
          <Text>Open draft</Text>
        </Pressable>
      </View>}
      secondary={<><Draft /><Pressable accessibilityRole="button" accessibilityLabel="Back to proof list"
        onPress={() => setDetail(false)}><Text>Back to list</Text></Pressable></>} />
  </View>;
}
const styles = StyleSheet.create({ panel: { padding: 24, gap: 16 } });
const surface = new URLSearchParams(location.search).get('surface');
createRoot(document.getElementById('root')).render(surface === 'panes' ? <PaneProof />
  : surface === 'unchanged' ? <WorkspaceColumns enabled={false}
    primary={<View style={{ height: 200 }}><Text>Unchanged primary</Text></View>}
    secondary={<Text>Unchanged secondary</Text>} /> : <Today />);
