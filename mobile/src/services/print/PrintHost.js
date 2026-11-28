// Renders the 80 mm receipt off screen and captures it as a PNG for thermal printers.
// Mounted once in the root layout; captureReceipt(sale) returns base64 PNG data.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { receiptModel } from './documents';
import { getLanguage } from '../../i18n';

const WIDTH = 576; // dots on 80 mm paper
let request = null;
let setJob = null;

export function captureReceipt(sale, cashGiven = null) {
  if (!setJob) return Promise.reject(new Error('Print host not mounted'));
  return new Promise((resolve, reject) => {
    request = { resolve, reject };
    setJob({ model: receiptModel(sale, cashGiven), at: Date.now() });
  });
}

const money = (n) => (Number(n) || 0).toLocaleString('fr-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ReceiptView({ m }) {
  const rtl = getLanguage() === 'ar';
  const line = { flexDirection: rtl ? 'row-reverse' : 'row', justifyContent: 'space-between' };
  const txt = { color: '#000', fontSize: 24, textAlign: rtl ? 'right' : 'left' };
  return (
    <View style={{ width: WIDTH, backgroundColor: '#fff', padding: 8 }}>
      <Text style={[txt, { fontSize: 32, fontWeight: '800', textAlign: 'center' }]}>{m.shop}</Text>
      {m.address ? <Text style={[txt, { textAlign: 'center' }]}>{m.address}</Text> : null}
      {m.phone ? <Text style={[txt, { textAlign: 'center' }]}>{m.phone}</Text> : null}
      <Text style={[txt, { textAlign: 'center', marginTop: 6 }]}>{m.number}</Text>
      <Text style={[txt, { textAlign: 'center' }]}>{m.date}</Text>
      {m.customer ? <Text style={txt}>{m.labels.customer} {m.customer}</Text> : null}
      {m.cashier ? <Text style={[txt, { fontSize: 20 }]}>{m.cashier}</Text> : null}
      <View style={{ borderTopWidth: 2, borderColor: '#000', marginVertical: 6 }} />
      {m.items.map((i, n) => (
        <View key={n} style={{ marginBottom: 4 }}>
          <Text style={txt}>{i.name}{i.manual ? ` (${m.labels.manual})` : ''}</Text>
          <View style={line}><Text style={txt}>{i.qty} × {money(i.price)}</Text><Text style={txt}>{money(i.total)}</Text></View>
        </View>
      ))}
      <View style={{ borderTopWidth: 2, borderColor: '#000', marginVertical: 6 }} />
      {m.lines.map(([k, v], n) => <View key={'l' + n} style={line}><Text style={txt}>{k}</Text><Text style={txt}>{v}</Text></View>)}
      <View style={[line, { borderTopWidth: 2, borderBottomWidth: 2, borderColor: '#000', paddingVertical: 4, marginVertical: 4 }]}>
        <Text style={[txt, { fontSize: 30, fontWeight: '800' }]}>{m.totalLabel}</Text>
        <Text style={[txt, { fontSize: 30, fontWeight: '800' }]}>{money(m.final)} {m.currency}</Text>
      </View>
      {m.pay.map(([k, v], n) => <View key={'p' + n} style={line}><Text style={[txt, { fontSize: 22 }]}>{k}</Text><Text style={[txt, { fontSize: 22 }]}>{v}</Text></View>)}
      <Text style={[txt, { fontSize: 20, marginTop: 4 }]}>{m.words}</Text>
      {m.footer ? <Text style={[txt, { textAlign: 'center', marginTop: 10 }]}>{m.footer}</Text> : null}
    </View>
  );
}

export default function PrintHost() {
  const [job, setJobState] = useState(null);
  const ref = useRef(null);
  useEffect(() => { setJob = setJobState; return () => { setJob = null; }; }, []);
  useEffect(() => {
    if (!job || !ref.current) return;
    const timer = setTimeout(async () => {
      const r = request;
      request = null;
      try {
        const data = await captureRef(ref, { format: 'png', result: 'base64', width: WIDTH });
        r && r.resolve(data);
      } catch (err) {
        r && r.reject(err);
      } finally {
        setJobState(null);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [job]);
  if (!job) return null;
  return (
    <View style={{ position: 'absolute', left: -2000, top: 0 }} pointerEvents="none">
      <View ref={ref} collapsable={false}><ReceiptView m={job.model} /></View>
    </View>
  );
}
