import { useCallback, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { groupsApi, slotsApi, type Group, type Slot } from '@/api';
import { ConfirmDialog, NoticeBanner } from '@/components/feedback';
import { Screen } from '@/components/screen';
import { Card, Progress } from '@/components/ui';
import { useWorkspaceData } from '@/features/account/use-workspace-data';
import { useAuth } from '@/features/auth/auth-context';
import { colors, radius, shadow, spacing, type } from '@/theme/tokens';

type FormState = { type: 'group' | 'slot' | 'bulk' | 'edit'; slot?: Slot } | { type: 'capacity'; group: Group } | null;
type Confirmation = { title: string; description: string; confirmLabel?: string; success: string; destructive: boolean; action: () => Promise<unknown> } | null;
type SlotFilter = 'ACTIVE' | 'INACTIVE' | 'ALL';
type CreatedCredential = { displayName: string; code: string; pin: string };
const PAGE_SIZE = 10;
const teacherBanner = require('../../../assets/images/finteen/journey-teacher-bg-v3.png');
const parentBanner = require('../../../assets/images/finteen/journey-parent-bg-v3.png');

export default function ManagementScreen() {
  const { session } = useAuth();
  const { groupId: pushGroupId } = useLocalSearchParams<{ groupId?: string }>();
  // Bấm push "có em nộp bài" / "báo cáo cả lớp" thì mở đúng lớp đó (param có sẵn lúc mount).
  const [selectedGroupId,setSelectedGroupId]=useState(() => pushGroupId ?? '');
  const { capacity, error: loadError, group, loading, openGroups, quota, reload, slots } = useWorkspaceData(selectedGroupId, 30_000);
  const teacher = session?.role === 'TEACHER';
  const active = slots.filter((slot) => slot.status === 'ACTIVE');
  const limit = Number(group?.slotLimit) || Number(quota?.limit) || (teacher ? 40 : 4);
  const quotaFree = Number(quota?.free);
  const available = capacity ?? (Number.isFinite(quotaFree) ? quotaFree : Math.max(0, limit - active.length));
  const [form, setForm] = useState<FormState>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<SlotFilter>('ACTIVE');
  const [page, setPage] = useState(1);
  const [showGroupMenu, setShowGroupMenu] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<CreatedCredential[]>([]);
  useFocusEffect(useCallback(() => {
    if (!pushGroupId) return;
    // Route params are external navigation state and can change while this tab remains mounted.
    setSelectedGroupId(pushGroupId); setSearch(''); setPage(1); setShowGroupMenu(false);
  }, [pushGroupId]));
  const normalizedSearch = search.trim().toLocaleLowerCase('vi');
  const visibleSlots = [...slots].filter((slot) => {
    const matchesFilter = filter === 'ALL' || (filter === 'ACTIVE' ? slot.status === 'ACTIVE' : slot.status !== 'ACTIVE');
    const matchesSearch = !normalizedSearch || `${slot.displayName ?? ''} ${slot.code ?? ''}`.toLocaleLowerCase('vi').includes(normalizedSearch);
    return matchesFilter && matchesSearch;
  }).sort((a, b) => (a.displayName ?? '').localeCompare(b.displayName ?? '', 'vi'));
  const totalPages = Math.max(1, Math.ceil(visibleSlots.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageSlots = visibleSlots.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  async function run(action: () => Promise<unknown>, success: string | ((result: unknown) => string)) {
    setBusy(true); setActionError(''); setMessage('');
    try { const result = await action(); setForm(null); setMessage(typeof success === 'function' ? success(result) : success); await reload(); }
    catch (reason) { setActionError(reason instanceof Error ? reason.message : 'Thao tác không thành công.'); }
    finally { setBusy(false); }
  }
  function confirm(title: string, description: string, action: () => Promise<unknown>, success: string, destructive = false, confirmLabel?: string) {
    setConfirmation({ title, description, confirmLabel, action, success, destructive });
  }

  return (
    <Screen title={teacher ? 'Lớp học' : 'Gia đình'} subtitle="Quản lý nhóm và hồ sơ trực tiếp trên máy chủ">
      {loading || busy ? <ActivityIndicator color={colors.green} /> : null}
      {(loadError || actionError) && !form ? <NoticeBanner kind="error" message={actionError || loadError} onClose={() => setActionError('')}/> : null}
      {message ? <NoticeBanner kind="success" message={message} onClose={() => setMessage('')}/> : null}

      {teacher && openGroups.length ? <View style={styles.classPicker}><View style={styles.classPickerHead}><View><Text style={styles.label}>LỚP ĐANG QUẢN LÝ</Text><Text style={styles.classPickerHint}>Chọn lớp để xem và quản lý học sinh</Text></View>{quotaFree>=5?<ActionButton small label="＋ Tạo lớp" onPress={()=>setForm({type:'group'})}/>:null}</View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.classTabs}>{openGroups.map((item)=><Pressable key={item.id} onPress={()=>{setSelectedGroupId(item.id);setSearch('');setPage(1);setShowGroupMenu(false);}} style={[styles.classTab,group?.id===item.id&&styles.classTabActive]}><Text style={[styles.classTabText,group?.id===item.id&&styles.classTabTextActive]}>{item.name}</Text><Text style={[styles.classTabMeta,group?.id===item.id&&styles.classTabMetaActive]}>{Number(item.slotUsed)||0}/{Number(item.slotLimit)||0} học sinh</Text></Pressable>)}</ScrollView></View>:null}

      <View style={styles.plan}>
        <Image contentFit="cover" contentPosition="right center" source={teacher ? teacherBanner : parentBanner} style={styles.planArt}/>
        <LinearGradient colors={['rgba(10,43,29,.96)','rgba(10,43,29,.78)','rgba(10,43,29,.2)']} end={{x:1,y:0}} start={{x:0,y:0}} style={styles.planShade}/>
        <View style={styles.planContent}><View style={styles.header}><View style={styles.flex}><Text style={styles.planLabel}>{teacher?'SỨC CHỨA LỚP HỌC':'HỒ SƠ GIA ĐÌNH'}</Text><Text style={styles.planName}>{active.length}<Text style={styles.planLimit}>/{limit}</Text> {teacher ? 'học sinh' : 'hồ sơ'}</Text></View></View>{group ? <Progress value={limit ? Math.min(100, active.length / limit * 100) : 0} color={colors.yellow}/> : <View style={styles.planEmpty}><SymbolView name={{ios:'plus.circle.fill',android:'add_circle',web:'add_circle'}} size={16} tintColor={colors.yellow} type="monochrome"/><Text style={styles.planEmptyText}>Tạo nhóm để bắt đầu sử dụng sức chứa</Text></View>}</View>
      </View>
      {group ? <View style={styles.capacityStrip}><View style={styles.capacityCopy}><Text style={styles.capacityLabel}>SỨC CHỨA CÒN LẠI</Text><Text style={styles.capacityHint}>{available > 0 ? `Có thể thêm ${available} ${teacher ? 'học sinh' : 'hồ sơ'} nữa` : `Đã sử dụng đủ ${limit} ${teacher ? 'học sinh' : 'hồ sơ'}`}</Text></View><View style={[styles.capacityBadge,available===0&&styles.capacityBadgeFull]}><Text style={[styles.capacityBadgeValue,available===0&&styles.capacityBadgeValueFull]}>{available > 0 ? available : '✓'}</Text><Text style={[styles.capacityBadgeText,available===0&&styles.capacityBadgeTextFull]}>{available > 0 ? 'CHỖ TRỐNG' : 'ĐÃ ĐẦY'}</Text></View></View> : null}

      {!group && !loading ? <Card style={styles.onboarding}>
        <View style={styles.onboardingIcon}><SymbolView name={{ios:teacher?'person.3.fill':'house.fill',android:teacher?'groups':'home',web:teacher?'groups':'home'}} size={31} tintColor={colors.greenDark} type="monochrome"/></View>
        <Text style={styles.onboardingEyebrow}>BƯỚC ĐẦU TIÊN</Text><Text style={styles.onboardingTitle}>{teacher ? 'Tạo lớp học của bạn' : 'Tạo không gian gia đình'}</Text><Text style={styles.onboardingText}>{teacher ? 'Đặt tên lớp, xác nhận đồng ý của phụ huynh rồi thêm hồ sơ học sinh.' : 'Đặt tên nhóm gia đình, sau đó tạo hồ sơ riêng cho từng trẻ.'}</Text>
        <View style={styles.steps}><View style={styles.step}><Text style={styles.stepNumber}>1</Text><Text style={styles.stepText}>Tạo {teacher?'lớp':'nhóm'}</Text></View><View style={styles.stepLine}/><View style={styles.step}><Text style={styles.stepNumber}>2</Text><Text style={styles.stepText}>Thêm hồ sơ</Text></View><View style={styles.stepLine}/><View style={styles.step}><Text style={styles.stepNumber}>3</Text><Text style={styles.stepText}>Theo dõi</Text></View></View>
        <ActionButton label={teacher ? '＋ Tạo lớp học' : '＋ Tạo nhóm gia đình'} onPress={() => setForm({ type: 'group' })}/>
        <Text style={styles.onboardingHint}>Bạn có thể đổi tên hoặc đóng nhóm sau trong phần tùy chọn.</Text>
      </Card> : null}

      {group ? <>
        <View style={styles.header}><View style={styles.flex}><Text style={styles.label}>{teacher ? 'LỚP ĐANG CHỌN' : 'GIA ĐÌNH CỦA BẠN'}</Text><Text style={styles.title}>{group.name}</Text></View><View style={styles.groupTools}><Pressable accessibilityLabel="Làm mới" onPress={() => void reload()} style={styles.toolButton}><SymbolView name={{ios:'arrow.clockwise',android:'refresh',web:'refresh'}} size={20} tintColor={colors.greenDark} type="monochrome"/></Pressable><Pressable accessibilityLabel="Mở tùy chọn nhóm" onPress={()=>setShowGroupMenu((value)=>!value)} style={styles.toolButton}><SymbolView name={{ios:'ellipsis',android:'more_horiz',web:'more_horiz'}} size={22} tintColor={colors.ink} type="monochrome"/></Pressable></View></View>
        {showGroupMenu?<View style={styles.groupMenu}><View style={styles.groupMenuCopy}><Text style={styles.groupMenuTitle}>Tùy chọn nhóm</Text><Text style={styles.groupMenuText}>Các thao tác ảnh hưởng đến toàn bộ {teacher?'lớp học':'gia đình'}.</Text></View>{teacher?<Pressable onPress={()=>{setShowGroupMenu(false);setForm({type:'capacity',group});}} style={styles.capacityButton}><Text style={styles.capacityButtonText}>Tăng sĩ số</Text></Pressable>:null}<Pressable onPress={()=>{setShowGroupMenu(false);confirm('Đóng nhóm?','Nhóm sẽ kết thúc và không thể mở lại. Slot đã cấp vẫn được tính là đã sử dụng.',()=>groupsApi.close(group.id),'Đã đóng nhóm.',true);}} style={styles.closeGroupButton}><SymbolView name={{ios:'xmark.circle',android:'cancel',web:'cancel'}} size={19} tintColor="#B44F35" type="monochrome"/><Text style={styles.closeGroupText}>Đóng nhóm</Text></Pressable></View>:null}
        {teacher && !group.consentConfirmed ? <Card style={styles.consent}><Text style={styles.name}>Cần xác nhận sự đồng ý của phụ huynh</Text><Text style={styles.meta}>Thầy cô cần xác nhận đã nhận được sự đồng ý của phụ huynh trước khi tạo hồ sơ học sinh.</Text><ActionButton label="Xác nhận đã có sự đồng ý" onPress={() => confirm('Xác nhận sự đồng ý', 'Thầy cô xác nhận đã nhận được sự đồng ý của phụ huynh học sinh?', () => groupsApi.consent(group.id), 'Đã xác nhận sự đồng ý của phụ huynh.')}/></Card> : null}
        <View style={styles.actions}>
          {available > 0 ? <ActionButton label="＋ Thêm hồ sơ" onPress={() => setForm({ type: 'slot' })} disabled={teacher && !group.consentConfirmed}/> : null}
          {teacher && available > 0 ? <ActionButton label="Thêm nhiều" secondary onPress={() => setForm({ type: 'bulk' })} disabled={!group.consentConfirmed}/> : null}
        </View>
        <View style={styles.directory}><View style={styles.searchBox}><Text style={styles.searchIcon}>⌕</Text><TextInput value={search} onChangeText={(value) => { setSearch(value); setPage(1); }} autoCapitalize="none" placeholder="Tìm theo tên hoặc mã đăng nhập" placeholderTextColor={colors.muted} style={styles.searchInput}/>{search ? <Pressable accessibilityLabel="Xóa nội dung tìm kiếm" onPress={() => { setSearch(''); setPage(1); }}><Text style={styles.clearSearch}>×</Text></Pressable> : null}</View><View style={styles.filters}><FilterButton label={`Đang hoạt động (${active.length})`} active={filter==='ACTIVE'} onPress={()=>{setFilter('ACTIVE');setPage(1);}}/><FilterButton label={`Ngừng (${slots.length-active.length})`} active={filter==='INACTIVE'} onPress={()=>{setFilter('INACTIVE');setPage(1);}}/><FilterButton label="Tất cả" active={filter==='ALL'} onPress={()=>{setFilter('ALL');setPage(1);}}/></View><View style={styles.resultSummary}><Text style={styles.resultCount}>{visibleSlots.length} {teacher?'học sinh':'hồ sơ'} phù hợp</Text>{visibleSlots.length > 0 ? <Text style={styles.pageCount}>Trang {currentPage}/{totalPages}</Text> : null}</View></View>
        {pageSlots.map((slot, index) => {
          const props={slot,onOpen:()=>router.push({pathname:'/learner/[id]',params:{id:slot.id}}),onEdit:()=>setForm({type:'edit' as const,slot}),onRemove:()=>confirm('Ẩn tài khoản?',`Tên và PIN của ${slot.displayName} sẽ bị xóa. Kết quả học tập được giữ ở dạng ẩn danh; chỗ đã dùng không được hoàn lại.`,()=>slotsApi.remove(slot.id),'Đã ẩn tài khoản.',true,'Ẩn tài khoản')};
          return <DirectorySlotRow key={slot.id} index={(currentPage-1)*PAGE_SIZE+index+1} {...props}/>;
        })}
        {totalPages > 1 ? <View style={styles.pagination}><Pressable accessibilityLabel="Trang trước" disabled={currentPage===1} onPress={()=>setPage(Math.max(1,currentPage-1))} style={[styles.pageButton,currentPage===1&&styles.pageButtonDisabled]}><Text style={styles.pageArrow}>‹</Text><Text style={styles.pageButtonText}>Trước</Text></Pressable><View style={styles.pageNumber}><Text style={styles.pageNumberText}>{currentPage}</Text></View><Pressable accessibilityLabel="Trang sau" disabled={currentPage===totalPages} onPress={()=>setPage(Math.min(totalPages,currentPage+1))} style={[styles.pageButton,currentPage===totalPages&&styles.pageButtonDisabled]}><Text style={styles.pageButtonText}>Sau</Text><Text style={styles.pageArrow}>›</Text></Pressable></View> : null}
        {!loading && slots.length === 0 ? <Text style={styles.empty}>Chưa có hồ sơ nào trong nhóm.</Text> : null}
        {slots.length > 0 && visibleSlots.length === 0 ? <Text style={styles.empty}>Không tìm thấy hồ sơ phù hợp.</Text> : null}
      </> : null}
      <ManagementForm key={`${form?.type ?? 'closed'}-${form?.type==='edit'?form.slot?.id??'':form?.type==='capacity'?form.group.id:''}`} form={form} groupId={group?.id} busy={busy} error={actionError} quotaFree={Number(quota?.free) || 0} onClearError={()=>setActionError('')} onClose={() => { setActionError(''); setForm(null); }} onCreated={setCreatedCredentials} onRun={run}/>
      <CredentialModal credentials={createdCredentials} onClose={()=>setCreatedCredentials([])}/>
      <ConfirmDialog visible={Boolean(confirmation)} title={confirmation?.title ?? ''} description={confirmation?.description ?? ''} confirmLabel={confirmation?.confirmLabel} destructive={confirmation?.destructive} busy={busy} onCancel={() => setConfirmation(null)} onConfirm={() => { const current=confirmation; if(!current)return; setConfirmation(null); void run(current.action,current.success); }}/>
    </Screen>
  );
}

function DirectorySlotRow({ slot, index, onOpen, onEdit, onRemove }: { slot: Slot; index: number; onOpen: () => void; onEdit: () => void; onRemove: () => void }) {
  const active=slot.status==='ACTIVE';
  return <View style={[styles.studentRow,!active&&styles.inactive]}>
    <Pressable accessibilityLabel={`Xem báo cáo của ${slot.displayName ?? 'hồ sơ đã xóa'}`} accessibilityRole="button" onPress={onOpen} style={styles.studentMain}><View style={styles.studentOrder}><Text style={styles.studentIndex}>{String(index).padStart(2,'0')}</Text></View><View style={styles.studentAvatar}><Text style={styles.studentAvatarText}>{slot.displayName?.charAt(0).toUpperCase()}</Text></View><View style={styles.flex}><Text numberOfLines={1} style={styles.studentName}>{slot.displayName||'Đã xóa dữ liệu'}</Text><View style={styles.inlineCode}><Text style={styles.inlineCodeLabel}>MÃ HỒ SƠ</Text><Text selectable style={styles.inlineCodeValue}>{slot.code??'—'}</Text></View></View><View style={[styles.statusBadge,active&&styles.statusBadgeActive]}><View style={[styles.statusDot,active&&styles.statusDotActive]}/><Text style={[styles.statusLabel,active&&styles.statusLabelActive]}>{active?'HOẠT ĐỘNG':'ĐÃ NGỪNG'}</Text></View></Pressable>
    <View style={styles.studentActions}>{active?<Pressable accessibilityLabel={`Sửa ${slot.displayName}`} onPress={onEdit} style={styles.actionButton}><SymbolView name={{ios:'pencil',android:'edit',web:'edit'}} size={16} tintColor={colors.greenDark} type="monochrome"/><Text style={styles.actionButtonText}>Sửa tên / PIN</Text></Pressable>:null}{slot.status!=='WIPED'?<Pressable accessibilityLabel={`Ẩn tài khoản ${slot.displayName}`} accessibilityRole="button" onPress={onRemove} style={[styles.actionButton,styles.deleteButton]}><SymbolView name={{ios:'trash',android:'delete',web:'delete'}} size={16} tintColor="#B44F35" type="monochrome"/><Text style={styles.deleteButtonText}>Ẩn tài khoản</Text></Pressable>:null}</View>
  </View>;
}

function FilterButton({label,active,onPress}:{label:string;active:boolean;onPress:()=>void}){return <Pressable onPress={onPress} style={[styles.filterButton,active&&styles.filterActive]}><Text style={[styles.filterText,active&&styles.filterTextActive]}>{label}</Text></Pressable>;}

function ManagementForm({ form, groupId, busy, error, quotaFree, onClearError, onClose, onCreated, onRun }: { form: FormState; groupId?: string; busy: boolean; error: string; quotaFree: number; onClearError: () => void; onClose: () => void; onCreated: (credentials: CreatedCredential[]) => void; onRun: (action: () => Promise<unknown>, success: string | ((result: unknown) => string)) => Promise<void> }) {
  const { session } = useAuth(); const [name,setName]=useState(form?.type==='edit'?form.slot?.displayName??'':''); const [pin,setPin]=useState(''); const [showPin,setShowPin]=useState(false); const [plannedSize,setPlannedSize]=useState(form?.type==='capacity'?String(Number(form.group.slotLimit)||''):''); const [bulk,setBulk]=useState(''); const [validation,setValidation]=useState('');
  if (!form) return null;
  const currentForm = form;
  const titles = { group: session?.role === 'TEACHER' ? 'Tạo lớp học' : 'Tạo nhóm gia đình', slot: 'Tạo hồ sơ trẻ', bulk: 'Tạo nhiều hồ sơ', edit: `Cập nhật · ${form.type==='edit'?form.slot?.displayName??'':''}`, capacity: 'Tăng sĩ số lớp' };
  async function submit() {
    setValidation('');
    if (currentForm.type === 'group') { if (!name.trim()) return setValidation('Hãy nhập tên nhóm.'); const size=Number(plannedSize); if(session?.role==='TEACHER'&&(!Number.isInteger(size)||size<5||size>quotaFree))return setValidation(quotaFree<5?'Bạn cần mua thêm lượt hồ sơ trước khi tạo lớp mới.':`Sĩ số phải từ 5 đến ${quotaFree}.`); return onRun(() => groupsApi.create(name, session?.role === 'TEACHER' ? 'CLASS' : 'FAMILY', session?.role === 'TEACHER' ? size : undefined), 'Đã tạo nhóm.'); }
    if (currentForm.type === 'capacity') { const size=Number(plannedSize);const current=Number(currentForm.group.slotLimit)||0;if(!Number.isInteger(size)||size<=current)return setValidation(`Sĩ số mới phải lớn hơn ${current}.`);return onRun(()=>groupsApi.updatePlannedSize(currentForm.group.id,size),'Đã tăng sĩ số lớp.'); }
    if (!groupId) return setValidation('Không tìm thấy nhóm đang mở.');
    if (currentForm.type === 'bulk') {
      try { const items=bulk.split(/\r?\n/).filter(Boolean).map((line)=>{const [displayName,slotPin]=line.split('|').map((v)=>v.trim());if(!displayName||!/^\d{6}$/.test(slotPin))throw new Error(`Dòng không hợp lệ: ${line}`);return {displayName,pin:slotPin};}); if(!items.length) throw new Error('Hãy nhập ít nhất một hồ sơ.'); return onRun(async () => { const created=await slotsApi.createBulk(groupId,items);onCreated(created.map((slot,index)=>({displayName:slot.displayName,code:slot.code??'',pin:items[index]?.pin??''})));return created; }, `Đã tạo ${items.length} hồ sơ.`); } catch(reason) { return setValidation(reason instanceof Error ? reason.message : 'Danh sách không hợp lệ.'); }
    }
    if (currentForm.type === 'edit' && currentForm.slot) { if(!name.trim())return setValidation('Hãy nhập tên trẻ.'); if(pin&&!/^\d{6}$/.test(pin))return setValidation('PIN phải gồm đúng 6 chữ số.'); return onRun(() => slotsApi.update(currentForm.slot!.id, name, pin || undefined), 'Đã cập nhật tên và PIN hồ sơ.'); }
    if (!/^\d{6}$/.test(pin)) return setValidation('PIN phải gồm đúng 6 chữ số.');
    if (!name.trim()) return setValidation('Hãy nhập tên trẻ.');
    return onRun(async () => { const created=await slotsApi.create({groupId,displayName:name,pin});onCreated([{displayName:created.displayName,code:created.code??'',pin}]);return created; }, (result) => {
      const code = (result as Slot | null)?.code;
      return code ? `Đã tạo hồ sơ trẻ. Mã đăng nhập: ${code}` : 'Đã tạo hồ sơ trẻ.';
    });
  }
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={styles.overlay}>
      <View style={styles.modal}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text style={styles.modalTitle}>{titles[form.type]}</Text>
          {error?<NoticeBanner kind="error" message={error} onClose={onClearError}/>:null}
          {form.type==='group'||form.type==='slot'||form.type==='edit'?<View style={styles.formField}>
            <Text style={styles.fieldLabel}>{form.type==='group'?'Tên nhóm':'Tên trẻ'} <Text style={styles.required}>*</Text></Text>
            <TextInput accessibilityLabel={form.type==='group'?'Tên nhóm':'Tên trẻ'} autoCapitalize="words" placeholder={form.type==='group'?'Ví dụ: Gia đình Nhà Nghèo':'Ví dụ: Nguyễn Minh An'} placeholderTextColor={colors.muted} value={name} onChangeText={setName} style={styles.input}/>
          </View>:null}
          {(form.type==='capacity'||form.type==='group'&&session?.role==='TEACHER')?<View style={styles.formField}>
            <Text style={styles.fieldLabel}>{form.type==='capacity'?'Sĩ số mới':'Sĩ số dự kiến'} <Text style={styles.required}>*</Text></Text>
            <TextInput accessibilityLabel={form.type==='capacity'?'Sĩ số mới':'Sĩ số dự kiến'} keyboardType="number-pad" placeholder={form.type==='capacity'?`Lớn hơn ${Number(form.group.slotLimit)||0}`:`Nhập từ 5 đến ${quotaFree}`} placeholderTextColor={colors.muted} value={plannedSize} onChangeText={(v)=>setPlannedSize(v.replace(/\D/g,''))} style={styles.input}/>
          </View>:null}
          {form.type==='slot'||form.type==='edit'?<View style={styles.formField}>
            <Text style={styles.fieldLabel}>{form.type==='edit'?'PIN mới':'Mã PIN đăng nhập'} {form.type==='slot'?<Text style={styles.required}>*</Text>:null}</Text>
            <View style={styles.pinRow}><TextInput accessibilityLabel={form.type==='edit'?'PIN mới':'Mã PIN đăng nhập'} secureTextEntry={!showPin} keyboardType="number-pad" maxLength={6} placeholder={form.type==='edit'?'Để trống nếu giữ nguyên PIN cũ':'Nhập đúng 6 chữ số'} placeholderTextColor={colors.muted} value={pin} onChangeText={(v)=>setPin(v.replace(/\D/g,''))} style={[styles.input,styles.pinInput]}/><Pressable accessibilityLabel={showPin?'Ẩn PIN':'Hiện PIN'} onPress={()=>setShowPin((value)=>!value)} style={styles.pinToggle}><Text style={styles.pinToggleText}>{showPin?'Ẩn':'Hiện'}</Text></Pressable></View>
            <Text style={styles.fieldHint}>{form.type==='edit'?'Chỉ nhập khi bạn muốn đổi PIN.':'Trẻ sẽ dùng PIN này cùng mã hồ sơ để đăng nhập.'}</Text>
          </View>:null}
          {form.type==='bulk'?<View style={styles.formField}>
            <Text style={styles.fieldLabel}>Danh sách tên và PIN <Text style={styles.required}>*</Text></Text>
            <TextInput accessibilityLabel="Danh sách tên và PIN" multiline numberOfLines={8} placeholder={'Mỗi hồ sơ một dòng, định dạng:\nNguyễn An | 012345\nTrần Bình | 654321'} placeholderTextColor={colors.muted} value={bulk} onChangeText={setBulk} style={[styles.input,styles.textarea]}/>
            <Text style={styles.fieldHint}>Phân cách tên và PIN 6 số bằng dấu |.</Text>
          </View>:null}
          {validation?<Text style={styles.errorText}>{validation}</Text>:null}
          <View style={styles.actions}><ActionButton secondary label="Hủy" onPress={onClose}/><ActionButton label="Lưu" disabled={busy} onPress={()=>void submit()}/></View>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

function CredentialModal({credentials,onClose}:{credentials:CreatedCredential[];onClose:()=>void}) {
  const copyText=credentials.map((item)=>`${item.displayName} | Mã đăng nhập: ${item.code||'—'} | PIN: ${item.pin}`).join('\n');
  return <Modal visible={credentials.length>0} transparent animationType="slide" onRequestClose={onClose}><View style={styles.overlay}><View style={styles.modal}><Text style={styles.modalTitle}>Lưu thông tin đăng nhập</Text><Text style={styles.credentialHint}>Hãy gửi riêng từng mã cho đúng người dùng. Bạn có thể sao chép toàn bộ danh sách bên dưới.</Text><ScrollView style={styles.credentialList}>{credentials.map((item,index)=><View key={`${item.code}-${index}`} style={styles.credentialCard}><Text style={styles.credentialName}>{item.displayName}</Text><Text selectable style={styles.credentialValue}>Mã đăng nhập: {item.code||'—'}</Text><Text selectable style={styles.credentialValue}>PIN: {item.pin}</Text></View>)}</ScrollView><View style={styles.actions}><ActionButton secondary label="Đóng" onPress={onClose}/><ActionButton label="Sao chép tất cả" onPress={()=>void Clipboard.setStringAsync(copyText)}/></View></View></View></Modal>;
}

function ActionButton({ label, onPress, secondary=false, danger=false, disabled=false, small=false }: { label:string; onPress:()=>void; secondary?:boolean; danger?:boolean; disabled?:boolean; small?:boolean }) {
  return <Pressable disabled={disabled} onPress={onPress} style={({pressed})=>[styles.button,small&&styles.buttonSmall,secondary&&styles.buttonSecondary,danger&&styles.buttonDanger,pressed&&styles.buttonPressed,disabled&&styles.buttonDisabled]}><Text style={[styles.buttonText,secondary&&styles.buttonTextSecondary,danger&&styles.buttonTextDanger]}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  capacityButton:{minHeight:44,paddingHorizontal:12,borderRadius:13,backgroundColor:colors.greenSoft,alignItems:'center',justifyContent:'center'},capacityButtonText:{color:colors.greenDark,fontSize:12,fontWeight:'900'},pinRow:{flexDirection:'row',alignItems:'center',gap:8},pinInput:{flex:1},pinToggle:{minWidth:58,minHeight:54,borderRadius:15,backgroundColor:colors.greenSoft,alignItems:'center',justifyContent:'center'},pinToggleText:{color:colors.greenDark,fontSize:11,fontWeight:'900'},credentialHint:{color:colors.muted,fontSize:11,lineHeight:17,marginBottom:12},credentialList:{maxHeight:360},credentialCard:{padding:13,borderRadius:14,backgroundColor:colors.canvas,borderWidth:1,borderColor:colors.line,marginBottom:9},credentialName:{color:colors.ink,fontSize:13,fontWeight:'900',marginBottom:6},credentialValue:{color:colors.greenDark,fontSize:12,fontWeight:'800',lineHeight:19},
  classPicker:{gap:10},classPickerHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},classPickerHint:{color:colors.muted,fontSize:10,marginTop:4},classTabs:{gap:8,paddingRight:10},classTab:{minWidth:132,paddingVertical:10,paddingHorizontal:13,borderRadius:14,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line},classTabActive:{backgroundColor:colors.ink,borderColor:colors.ink},classTabText:{color:colors.ink,fontSize:11,fontWeight:'900'},classTabTextActive:{color:colors.yellow},classTabMeta:{color:colors.muted,fontSize:8,marginTop:4},classTabMetaActive:{color:'#C7D9D0'},
  plan:{height:122,borderRadius:24,backgroundColor:colors.ink,overflow:'hidden',...shadow.large},planArt:{position:'absolute',inset:0,width:'100%',height:'100%'},planShade:{position:'absolute',inset:0},planContent:{flex:1,padding:17,justifyContent:'space-between'},header:{flexDirection:'row',alignItems:'center',gap:12},flex:{flex:1},planLabel:{...type.eyebrow,color:'#C7D9D0'},planName:{color:colors.white,fontSize:22,fontWeight:'900',marginTop:4},planLimit:{color:'#A9CABB',fontSize:15},capacityStrip:{minHeight:58,marginTop:-7,marginHorizontal:10,paddingVertical:10,paddingHorizontal:14,borderBottomLeftRadius:18,borderBottomRightRadius:18,backgroundColor:colors.white,borderWidth:1,borderTopWidth:0,borderColor:colors.line,flexDirection:'row',alignItems:'center',gap:12,...shadow.card},capacityCopy:{flex:1},capacityLabel:{...type.eyebrow,color:colors.green},capacityHint:{color:colors.muted,fontSize:12,lineHeight:17,marginTop:2},capacityBadge:{minWidth:84,paddingVertical:7,paddingHorizontal:10,borderRadius:12,backgroundColor:colors.greenSoft,alignItems:'center'},capacityBadgeFull:{backgroundColor:colors.yellowSoft},capacityBadgeValue:{color:colors.greenDark,fontSize:17,fontWeight:'900'},capacityBadgeValueFull:{color:'#806500'},capacityBadgeText:{color:colors.greenDark,fontSize:10,fontWeight:'900',marginTop:1},capacityBadgeTextFull:{color:'#806500'},label:{...type.eyebrow,color:colors.green},title:{...type.h2,color:colors.ink,marginTop:4},groupTools:{flexDirection:'row',gap:8},toolButton:{width:44,height:44,borderRadius:14,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,alignItems:'center',justifyContent:'center'},groupMenu:{padding:15,borderRadius:18,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,flexDirection:'row',alignItems:'center',gap:12,...shadow.card},groupMenuCopy:{flex:1},groupMenuTitle:{color:colors.ink,fontSize:14,fontWeight:'900'},groupMenuText:{color:colors.muted,fontSize:12,lineHeight:17,marginTop:3},closeGroupButton:{minHeight:44,paddingHorizontal:12,borderRadius:13,backgroundColor:colors.coralSoft,flexDirection:'row',alignItems:'center',gap:6},closeGroupText:{color:'#B44F35',fontSize:12,fontWeight:'900'},refresh:{minHeight:44,paddingHorizontal:13,borderRadius:14,backgroundColor:colors.greenSoft,alignItems:'center',justifyContent:'center'},refreshText:{color:colors.greenDark,fontSize:12,fontWeight:'900'},consent:{backgroundColor:colors.yellowSoft},slot:{gap:12},slotTop:{flexDirection:'row',alignItems:'center',gap:11},inactive:{opacity:.65},avatar:{width:46,height:46,borderRadius:radius.md,backgroundColor:colors.yellowSoft,alignItems:'center',justifyContent:'center'},avatarText:{color:'#705800',fontWeight:'900'},name:{color:colors.ink,fontSize:14,fontWeight:'900'},meta:{color:colors.muted,fontSize:12,lineHeight:18,marginTop:4},codeBox:{backgroundColor:colors.ink,borderRadius:radius.lg,paddingVertical:14,paddingHorizontal:16,alignItems:'center',borderWidth:2,borderColor:colors.yellow},codeLabel:{color:colors.yellow,fontSize:11,fontWeight:'900',letterSpacing:1.2},codeValue:{color:colors.white,fontSize:26,fontWeight:'900',letterSpacing:4,marginTop:5},codeHint:{color:'#BFD2C8',fontSize:11,marginTop:4},directory:{gap:11},searchBox:{height:56,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:15,borderRadius:17,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,...shadow.card},searchIcon:{color:colors.greenDark,fontSize:26},searchInput:{flex:1,color:colors.ink,fontSize:14},clearSearch:{color:colors.muted,fontSize:26,paddingHorizontal:4},filters:{flexDirection:'row',gap:7},filterButton:{flex:1,minHeight:46,paddingHorizontal:7,borderRadius:15,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,alignItems:'center',justifyContent:'center'},filterActive:{backgroundColor:colors.ink,borderColor:colors.ink},filterText:{color:colors.muted,fontSize:11,fontWeight:'800',textAlign:'center'},filterTextActive:{color:colors.yellow},resultSummary:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},resultCount:{color:colors.muted,fontSize:12,fontWeight:'700'},pageCount:{color:colors.greenDark,fontSize:12,fontWeight:'900'},studentRow:{borderRadius:20,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,overflow:'hidden',...shadow.card},studentMain:{minHeight:82,flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:13,paddingVertical:12},studentOrder:{width:30,height:30,borderRadius:9,backgroundColor:colors.canvas,alignItems:'center',justifyContent:'center'},studentIndex:{color:colors.muted,fontSize:11,fontWeight:'900'},studentAvatar:{width:49,height:49,borderRadius:16,backgroundColor:colors.yellowSoft,alignItems:'center',justifyContent:'center'},studentAvatarText:{color:colors.ink,fontSize:16,fontWeight:'900'},studentName:{color:colors.ink,fontSize:15,fontWeight:'900'},inlineCode:{flexDirection:'row',alignItems:'center',gap:6,marginTop:5},inlineCodeLabel:{color:colors.greenDark,fontSize:10,fontWeight:'900'},inlineCodeValue:{color:colors.ink,fontSize:12,fontWeight:'900',letterSpacing:1.2},statusBadge:{paddingHorizontal:8,paddingVertical:7,borderRadius:10,backgroundColor:'#ECEFED',flexDirection:'row',alignItems:'center',gap:5},statusBadgeActive:{backgroundColor:colors.greenSoft},statusDot:{width:6,height:6,borderRadius:3,backgroundColor:colors.muted},statusDotActive:{backgroundColor:colors.green},statusLabel:{color:colors.muted,fontSize:10,fontWeight:'900'},statusLabelActive:{color:colors.greenDark},studentActions:{minHeight:60,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12,paddingVertical:8,borderTopWidth:1,borderTopColor:colors.line,backgroundColor:'#FAFBF8'},actionButton:{flex:1,minHeight:44,borderRadius:12,backgroundColor:colors.greenSoft,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6},actionButtonText:{color:colors.greenDark,fontSize:11,fontWeight:'900'},returnButton:{backgroundColor:'#FFF3E9'},returnButtonText:{color:'#9A654F',fontSize:11,fontWeight:'900'},deleteButton:{backgroundColor:colors.coralSoft},deleteButtonText:{color:'#B44F35',fontSize:11,fontWeight:'900'},pagination:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:12,paddingTop:6,paddingBottom:4},pageButton:{minWidth:98,height:48,paddingHorizontal:14,borderRadius:15,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7},pageButtonDisabled:{opacity:.38},pageButtonText:{color:colors.greenDark,fontSize:12,fontWeight:'900'},pageArrow:{color:colors.greenDark,fontSize:22,lineHeight:24},pageNumber:{width:44,height:44,borderRadius:15,backgroundColor:colors.ink,alignItems:'center',justifyContent:'center'},pageNumberText:{color:colors.yellow,fontSize:14,fontWeight:'900'},actions:{flexDirection:'row',flexWrap:'wrap',gap:10,marginTop:10},button:{minHeight:54,paddingHorizontal:19,borderRadius:17,backgroundColor:colors.ink,alignItems:'center',justifyContent:'center',...shadow.button},buttonSmall:{minHeight:46,paddingHorizontal:15},buttonSecondary:{backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,shadowOpacity:0},buttonDanger:{backgroundColor:colors.white,borderWidth:1,borderColor:'#EDC1B7',shadowOpacity:0},buttonPressed:{opacity:.76,transform:[{scale:.985}]},buttonDisabled:{opacity:.42},buttonText:{color:colors.white,fontWeight:'900',fontSize:12},buttonTextSecondary:{color:colors.greenDark},buttonTextDanger:{color:'#B44F35'},error:{backgroundColor:colors.coralSoft,borderColor:'#F0B9AA'},errorText:{color:'#B44F35',fontWeight:'700',fontSize:12},success:{backgroundColor:colors.greenSoft,borderColor:'#BDE5CF'},successText:{color:colors.greenDark,fontWeight:'700'},empty:{color:colors.muted,textAlign:'center',padding:20},overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(15,42,29,.35)'},modal:{maxHeight:'85%',backgroundColor:colors.white,borderTopLeftRadius:radius.xxl,borderTopRightRadius:radius.xxl,padding:spacing.lg},modalTitle:{...type.h2,color:colors.ink,marginBottom:16},formField:{marginBottom:14},fieldLabel:{color:colors.ink,fontSize:12,fontWeight:'900',marginBottom:7},required:{color:colors.coral},fieldHint:{color:colors.muted,fontSize:11,lineHeight:16,marginTop:-4},input:{minHeight:54,borderWidth:1.5,borderColor:colors.line,borderRadius:17,paddingHorizontal:14,color:colors.ink,fontSize:14},textarea:{height:180,textAlignVertical:'top',paddingTop:12},
  planEmpty:{height:28,borderRadius:10,backgroundColor:'rgba(255,255,255,.12)',flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:10},planEmptyText:{color:'#D8E7DF',fontSize:9,fontWeight:'700'},onboarding:{minHeight:330,alignItems:'center',paddingHorizontal:22,paddingVertical:25},onboardingIcon:{width:68,height:68,borderRadius:23,backgroundColor:colors.greenSoft,alignItems:'center',justifyContent:'center'},onboardingEyebrow:{...type.eyebrow,color:colors.greenDark,marginTop:16},onboardingTitle:{color:colors.ink,fontFamily:'Fraunces_700Bold',fontSize:24,lineHeight:30,textAlign:'center',marginTop:5},onboardingText:{color:colors.muted,fontSize:11,lineHeight:17,textAlign:'center',maxWidth:285,marginTop:7},steps:{width:'100%',flexDirection:'row',alignItems:'flex-start',justifyContent:'center',marginVertical:22},step:{width:72,alignItems:'center',gap:7},stepNumber:{width:31,height:31,borderRadius:11,backgroundColor:colors.ink,color:colors.yellow,textAlign:'center',textAlignVertical:'center',fontSize:11,fontWeight:'900',overflow:'hidden'},stepText:{color:colors.inkSoft,fontSize:9,fontWeight:'800',textAlign:'center'},stepLine:{flex:1,height:1,backgroundColor:colors.line,marginTop:15},onboardingHint:{color:colors.muted,fontSize:9,lineHeight:14,textAlign:'center',marginTop:13},
});
