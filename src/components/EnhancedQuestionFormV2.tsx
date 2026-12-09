import React, { useState, useRef, useEffect } from 'react';
import { RichTextDisplay } from './RichTextDisplay';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Plus, Type, Calculator, AlignLeft, Trash2, Image as ImageIcon, Upload, Download, FileJson, Pencil, Save, X, ChevronUp, ChevronDown, Table as TableIcon, Sparkles, Loader2, Library, BookmarkPlus, Video, Music2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { QuestionBankManager, saveQuestionToBank } from './QuestionBankManager';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { Question } from '@/types';
import { MathSymbolToolbar, processMathText, convertToUnicode, processRichTextPaste } from './MathFormulaProcessor';
import { ImageUploadField } from './ImageUploadField';
import { supabase } from '@/integrations/supabase/client';

interface EnhancedQuestionFormV2Props {
  onAddQuestion: (question: Question) => void;
  onRemoveQuestion?: (questionId: string) => void;
  onUpdateQuestion?: (question: Question) => void;
  existingQuestions?: Question[];
}

export const EnhancedQuestionFormV2: React.FC<EnhancedQuestionFormV2Props> = ({
  onAddQuestion,
  onRemoveQuestion,
  onUpdateQuestion,
  existingQuestions = []
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const builderRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const [bankOpen, setBankOpen] = useState(false);
  const [audioUploading, setAudioUploading] = useState(false);

  const handleAudioUpload = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('audio/')) { toast.error('Choose an audio file.'); return; }
    if (file.size > 50 * 1024 * 1024) { toast.error('Audio files must be 50 MB or smaller.'); return; }
    if (!user) { toast.error('Sign in as a teacher to upload audio.'); return; }
    setAudioUploading(true);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${user.id}/${crypto.randomUUID()}-${safeName}`;
    try {
      const { error } = await supabase.storage.from('question-audio').upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      const { data } = supabase.storage.from('question-audio').getPublicUrl(path);
      setCurrentQuestion((question) => ({ ...question, audioUrl: data.publicUrl }));
      toast.success('Audio added to the question.');
    } catch (error) {
      console.error('Question audio upload failed:', error);
      toast.error(`Audio upload failed: ${error instanceof Error ? error.message : 'Check the question-audio bucket migration.'}`);
    } finally { setAudioUploading(false); }
  };

  const handleSaveToBank = async (question: Question) => {
    if (!user) return;
    try {
      await saveQuestionToBank(user.id, question);
      toast.success('Saved to Question Bank');
    } catch (e) {
      console.error(e);
      toast.error('Could not save to Question Bank');
    }
  };

  const handleInsertFromBank = (question: Question) => {
    onAddQuestion({ ...question, id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` });
    toast.success('Question added from bank');
  };


  const startEditing = (question: Question) => {
    setEditingId(question.id);
    setCurrentQuestion({
      ...question,
      options: [...question.options],
      optionImages: question.optionImages ? [...question.optionImages] : ['', '', '', ''],
    });
    // Populate the rich-text builder fields imperatively, then scroll up to it
    setTimeout(() => {
      if (questionRichRef.current) questionRichRef.current.innerHTML = question.question || '';
      question.options.forEach((opt, i) => {
        if (optionRichRefs.current[i]) optionRichRefs.current[i]!.innerHTML = opt || '';
      });
      if (explanationRichRef.current) explanationRichRef.current.innerHTML = question.explanation || '';
      builderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const resetBuilder = () => {
    if (questionRichRef.current) questionRichRef.current.innerHTML = '';
    optionRichRefs.current.forEach((ref) => { if (ref) ref.innerHTML = ''; });
    if (explanationRichRef.current) explanationRichRef.current.innerHTML = '';
    setCurrentQuestion({
      id: '',
      question: '',
      questionImage: '',
      options: ['', '', '', ''],
      optionImages: ['', '', '', ''],
      correctAnswer: 0,
      explanation: '',
      explanationImage: '',
      lessonPlanCategory: '',
      videoUrl: '',
      audioUrl: '',
    });
    // clear any pasted image metadata tracked while building a question
    try { setPastedImages && setPastedImages([]); } catch (e) { /* noop if not initialized yet */ }
  };

  const cancelEditing = () => {
    setEditingId(null);
    resetBuilder();
  };

  const [currentQuestion, setCurrentQuestion] = useState<Question>({
    id: '',
    question: '',
    questionImage: '',
    options: ['', '', '', ''],
    optionImages: ['', '', '', ''],
    correctAnswer: 0,
    explanation: '',
    explanationImage: '',
    lessonPlanCategory: '',
    videoUrl: '',
    audioUrl: '',
  });

  interface PastedImage {
    id: string;
    src: string;
    width: number; // percent
    layout: 'inline' | 'block' | 'horizontal-left' | 'horizontal-right';
    field: 'question' | 'explanation' | 'option';
    index?: number;
  }

  const [pastedImages, setPastedImages] = useState<PastedImage[]>([]);
  const [defaultImageWidth, setDefaultImageWidth] = useState<number>(5); // default very small size

  const questionRef = useRef<HTMLTextAreaElement>(null);
  const questionRichRef = useRef<HTMLDivElement>(null);
  const optionRichRefs = useRef<(HTMLDivElement | null)[]>([null, null, null, null]);
  const explanationRichRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLInputElement | null)[]>([]);
  const explanationRef = useRef<HTMLTextAreaElement>(null);
  const [activeMathField, setActiveMathField] = useState<{field: 'question' | 'explanation' | 'option', index?: number} | null>(null);
  const [tableRows, setTableRows] = useState(2);
  const [tableCols, setTableCols] = useState(2);

  // Enhanced text processing for math/science content
  const enhancedProcessText = (text: string): string => {
    // First apply basic processing
    let processed = processMathText(text);
    
    // Then convert common patterns to unicode
    processed = convertToUnicode(processed);
    
    // Handle special formatting patterns
    processed = processed
      // Preserve scientific notation
      .replace(/(\d+(?:\.\d+)?)[eE]([+-]?\d+)/g, '$1×10$2')
      // Handle chemical formulas (preserve subscripts in compounds)
      .replace(/(H|He|Li|Be|B|C|N|O|F|Ne|Na|Mg|Al|Si|P|S|Cl|Ar|K|Ca|Sc|Ti|V|Cr|Mn|Fe|Co|Ni|Cu|Zn|Ga|Ge|As|Se|Br|Kr|Rb|Sr|Y|Zr|Nb|Mo|Tc|Ru|Rh|Pd|Ag|Cd|In|Sn|Sb|Te|I|Xe|Cs|Ba|La|Ce|Pr|Nd|Pm|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu|Hf|Ta|W|Re|Os|Ir|Pt|Au|Hg|Tl|Pb|Bi|Po|At|Rn|Fr|Ra|Ac|Th|Pa|U|Np|Pu|Am|Cm|Bk|Cf|Es|Fm|Md|No|Lr|Rf|Db|Sg|Bh|Hs|Mt|Ds|Rg|Cn|Nh|Fl|Mc|Lv|Ts|Og)(\d+)/g, '$1$2')
      // Handle fractions in text format
      .replace(/(\d+)\/(\d+)/g, (match, num, den) => {
        const fractionMap: {[key: string]: string} = {
          '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾',
          '1/5': '⅕', '2/5': '⅖', '3/5': '⅗', '4/5': '⅘', '1/6': '⅙', '5/6': '⅚',
          '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞'
        };
        return fractionMap[match] || match;
      });
    
    return processed;
  };

  const sanitizeHTML = (html: string): string => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    
    // Remove unsafe tags
    const unsafeTags = ['script', 'iframe', 'object', 'embed', 'link', 'meta'];
    unsafeTags.forEach(tag => doc.querySelectorAll(tag).forEach(n => n.remove()));
    
    // Remove event handler attributes
    doc.querySelectorAll('*').forEach(el => {
      [...el.attributes].forEach(attr => {
        if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
      });
    });

    // Hide KaTeX duplicate content
    doc.querySelectorAll('.katex-html').forEach(el => (el as HTMLElement).style.display = 'none');
    
    return doc.body.innerHTML;
  };

  const handlePaste = (
    e: React.ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>,
    field: 'question' | 'explanation' | 'option',
    index?: number
  ) => {
    e.preventDefault();
    
    const htmlData = e.clipboardData.getData('text/html');
    const textData = e.clipboardData.getData('text/plain');
    let pastedContent = '';
    
    if (htmlData && htmlData.trim()) {
      pastedContent = sanitizeHTML(htmlData);
    } else if (textData) {
      // Convert plain text to HTML preserving line breaks
      pastedContent = textData
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br>');
    }

    if (!pastedContent) return;
    
    if (field === 'question') {
      setCurrentQuestion(prev => ({ ...prev, question: prev.question + pastedContent }));
    } else if (field === 'explanation') {
      setCurrentQuestion(prev => ({ ...prev, explanation: prev.explanation + pastedContent }));
    } else if (field === 'option' && typeof index === 'number') {
      const newOptions = [...currentQuestion.options];
      newOptions[index] = newOptions[index] + pastedContent;
      setCurrentQuestion(prev => ({ ...prev, options: newOptions }));
    }
    
    toast.success('Content pasted with formatting preserved!');
  };

  // Serialize editor HTML while stripping the drag-to-resize handles (they are UI-only)
  const cleanEditorHTML = (target: HTMLDivElement): string => {
    const clone = target.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.qb-table-resizer').forEach(el => el.remove());
    return clone.innerHTML;
  };

  const syncRichFieldState = (
    target: HTMLDivElement,
    field: 'question' | 'explanation' | 'option',
    index?: number
  ) => {
    const html = cleanEditorHTML(target);
    if (field === 'question') {
      setCurrentQuestion(prev => ({ ...prev, question: html }));
    } else if (field === 'explanation') {
      setCurrentQuestion(prev => ({ ...prev, explanation: html }));
    } else if (field === 'option' && typeof index === 'number') {
      setCurrentQuestion(prev => {
        const newOptions = [...prev.options];
        newOptions[index] = html;
        return { ...prev, options: newOptions };
      });
    }
  };

  const handleImagePaste = (
    file: File,
    target: HTMLDivElement,
    field: 'question' | 'explanation' | 'option',
    index?: number
  ) => {
    if (!file.type.startsWith('image/')) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image size should be less than 5MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const imageData = reader.result as string;
      const imageElement = document.createElement('img');
      imageElement.src = imageData;
      imageElement.alt = 'Pasted image';
      imageElement.style.display = 'inline-block';
      imageElement.style.maxWidth = '100%';
      imageElement.style.height = 'auto';
      imageElement.style.verticalAlign = 'middle';
      imageElement.style.margin = '0 0.25rem';
      imageElement.style.borderRadius = '0.375rem';
      // assign a stable id so we can find and control this image later
      const imgId = `img-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
      imageElement.dataset.imageId = imgId;
      const defaultWidth = defaultImageWidth; // use global default
      imageElement.draggable = true;
      setPastedImages(prev => [...prev, { id: imgId, src: imageData, width: defaultWidth, layout: 'inline', field, index }]);
      applyPastedImageLayout(imageElement, { width: defaultWidth, layout: 'inline' });

      // attach dragstart so we can drag with mouse
      imageElement.addEventListener('dragstart', (ev: DragEvent) => {
        try { ev.dataTransfer?.setData('text/plain', imgId); } catch (e) { /* ignore */ }
      });

      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0 && target.contains(selection.anchorNode)) {
        const range = selection.getRangeAt(0);
        range.deleteContents();
        range.insertNode(imageElement);
        range.setStartAfter(imageElement);
        range.collapse(true);
      } else {
        target.appendChild(imageElement);
      }

      target.focus();
      syncRichFieldState(target, field, index);
      toast.success('Image pasted successfully!');
    };
    reader.onerror = () => {
      toast.error('Failed to read the pasted image');
    };
    reader.readAsDataURL(file);
  };

  // Helpers to control pasted images (resize, reorder, remove)
  const applyPastedImageLayout = (img: HTMLImageElement, image: Pick<PastedImage, 'width' | 'layout'>) => {
    const isInline = image.layout === 'inline';
    const width = Math.max(isInline ? 3 : 20, Math.min(100, image.width));
    img.style.width = `${width}%`;
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    img.style.display = image.layout === 'block' ? 'block' : 'inline-block';
    img.style.float = image.layout === 'horizontal-left' ? 'left' : image.layout === 'horizontal-right' ? 'right' : 'none';
    img.style.margin = image.layout === 'block' ? '0.5rem 0' : isInline ? '0 0.25rem' : '0.5rem 1rem 0.5rem 0';
    img.style.clear = image.layout === 'block' ? 'both' : 'none';
    img.style.verticalAlign = 'middle';
  };

  const updatePastedImageWidth = (id: string, width: number) => {
    setPastedImages(prev => prev.map(p => p.id === id ? { ...p, width } : p));
    const img = document.querySelector(`img[data-image-id="${id}"]`) as HTMLImageElement | null;
    if (img) applyPastedImageLayout(img, { width, layout: pastedImages.find(p => p.id === id)?.layout || 'block' });
  };

  const updatePastedImageLayout = (id: string, layout: PastedImage['layout']) => {
    setPastedImages(prev => prev.map(p => p.id === id ? { ...p, layout } : p));
    const img = document.querySelector(`img[data-image-id="${id}"]`) as HTMLImageElement | null;
    const current = pastedImages.find(p => p.id === id);
    if (img && current) applyPastedImageLayout(img, { width: current.width, layout });
  };

  const removePastedImage = (id: string) => {
    const target = pastedImages.find(p => p.id === id);
    setPastedImages(prev => prev.filter(p => p.id !== id));
    const img = document.querySelector(`img[data-image-id="${id}"]`);
    if (img && img.parentNode) img.parentNode.removeChild(img);
    // Update the underlying editor field HTML state for the affected field
    if (target) {
      if (target.field === 'question' && questionRichRef.current) syncRichFieldState(questionRichRef.current, 'question');
      if (target.field === 'explanation' && explanationRichRef.current) syncRichFieldState(explanationRichRef.current, 'explanation');
      if (target.field === 'option' && typeof target.index === 'number' && optionRichRefs.current[target.index]) syncRichFieldState(optionRichRefs.current[target.index]!, 'option', target.index);
    }
  };

  const movePastedImage = (id: string, direction: 'left' | 'right') => {
    // reorder within the same field/editor
    const img = document.querySelector(`img[data-image-id="${id}"]`);
    if (!img) return;
    const parent = img.parentElement;
    if (!parent) return;
    if (direction === 'left') {
      const prev = img.previousSibling;
      if (prev) parent.insertBefore(img, prev);
    } else {
      const next = img.nextSibling;
      if (next && next.nextSibling) parent.insertBefore(img, next.nextSibling);
      else parent.appendChild(img);
    }
    // reorder state array to reflect visual order among same-field images
    setPastedImages(prev => {
      const idx = prev.findIndex(p => p.id === id);
      if (idx < 0) return prev;
      const target = prev[idx];
      const others = prev.filter(p => p.field === target.field && p.index === target.index);
      // compute order of images in DOM for this field
      const fieldImgs = Array.from((target.field === 'question' ? questionRichRef.current : target.field === 'explanation' ? explanationRichRef.current : optionRichRefs.current[target.index!])?.querySelectorAll('img') || []) as HTMLImageElement[];
      const domOrderIds = fieldImgs.map(i => i.dataset.imageId || '');
      // stable sort prev by domOrderIds when field matches
      const reordered = prev.slice().sort((a, b) => {
        if (a.field !== target.field || a.index !== target.index) return 0;
        const ai = domOrderIds.indexOf(a.id);
        const bi = domOrderIds.indexOf(b.id);
        return ai - bi;
      });
      return reordered;
    });
    // Sync editor state
    const targetMeta = pastedImages.find(p => p.id === id);
    if (targetMeta) {
      if (targetMeta.field === 'question' && questionRichRef.current) syncRichFieldState(questionRichRef.current, 'question');
      if (targetMeta.field === 'explanation' && explanationRichRef.current) syncRichFieldState(explanationRichRef.current, 'explanation');
      if (targetMeta.field === 'option' && typeof targetMeta.index === 'number' && optionRichRefs.current[targetMeta.index]) syncRichFieldState(optionRichRefs.current[targetMeta.index]!, 'option', targetMeta.index);
    }
  };

  // Setup dragstart/dragover/drop handlers on builder container so images can be moved by mouse
  useEffect(() => {
    const container = builderRef.current;
    if (!container) return;

    // Make every image inside the editors draggable (covers images loaded when editing)
    const normalizeImages = () => {
      const imgs = Array.from(container.querySelectorAll('.rich-text-editor img')) as HTMLImageElement[];
      imgs.forEach((img) => {
        img.draggable = true;
        if (!img.dataset.imageId) {
          img.dataset.imageId = `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        }
      });
      // Attach column resizers to any tables loaded/created inside the editors
      const tables = Array.from(container.querySelectorAll('.rich-text-editor table')) as HTMLTableElement[];
      tables.forEach((table) => {
        if (table.dataset.resizersAttached === 'true') return;
        attachTableResizers(table);
      });
    };
    normalizeImages();
    const observer = new MutationObserver(() => normalizeImages());
    observer.observe(container, { childList: true, subtree: true });

    const onDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement;
      if (target && target.tagName === 'IMG' && target.closest('.rich-text-editor')) {
        const img = target as HTMLImageElement;
        if (!img.dataset.imageId) {
          img.dataset.imageId = `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        }
        try { e.dataTransfer?.setData('text/plain', img.dataset.imageId); } catch (err) { /* ignore */ }
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      }
    };

    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    };

    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const data = e.dataTransfer?.getData('text/plain');
      if (!data) return;
      const img = document.querySelector(`img[data-image-id="${data}"]`) as HTMLImageElement | null;
      if (!img) return;
      // find nearest rich-text editor target
      const targetEl = (e.target as Element).closest('.rich-text-editor') as HTMLDivElement | null;
      if (!targetEl) return;
      // remove from previous parent
      const prevParent = img.parentElement;
      if (prevParent) prevParent.removeChild(img);
      // insert at drop point if possible
      let range: Range | null = null;
      try {
        const x = (e as DragEvent).clientX;
        const y = (e as DragEvent).clientY;
        if ((document as any).caretRangeFromPoint) {
          range = (document as any).caretRangeFromPoint(x, y) as Range;
        } else if ((document as any).caretPositionFromPoint) {
          const pos = (document as any).caretPositionFromPoint(x, y);
          range = document.createRange();
          range.setStart(pos.offsetNode, pos.offset);
        }
      } catch (err) {
        range = null;
      }
      if (range && targetEl.contains(range.startContainer)) {
        range.insertNode(img);
      } else {
        targetEl.appendChild(img);
      }

      // keep inline images inline after moving
      if (img.style.display !== 'inline-block') img.style.display = 'block';

      // reorder pastedImages to match DOM order for the affected field
      const field = targetEl === questionRichRef.current ? 'question' : targetEl === explanationRichRef.current ? 'explanation' : 'option';
      const optionIndex = field === 'option' ? Array.from(targetEl.parentElement?.querySelectorAll('.rich-text-editor') || []).indexOf(targetEl) : undefined;
      const fieldImgs = Array.from(targetEl.querySelectorAll('img')) as HTMLImageElement[];
      const domOrderIds = fieldImgs.map(i => i.dataset.imageId || '');
      setPastedImages(prev => {
        const others = prev.filter(p => !(p.field === field && p.index === optionIndex));
        const fieldItems = prev.filter(p => p.field === field && p.index === optionIndex).slice();
        fieldItems.sort((a,b) => domOrderIds.indexOf(a.id) - domOrderIds.indexOf(b.id));
        return [...others, ...fieldItems];
      });
      // sync HTML state
      if (targetEl === questionRichRef.current) syncRichFieldState(questionRichRef.current!, 'question');
      else if (targetEl === explanationRichRef.current) syncRichFieldState(explanationRichRef.current!, 'explanation');
      else if (typeof optionIndex === 'number' && optionRichRefs.current[optionIndex]) syncRichFieldState(optionRichRefs.current[optionIndex]!, 'option', optionIndex);
    };

    container.addEventListener('dragstart', onDragStart);
    container.addEventListener('dragover', onDragOver);
    container.addEventListener('drop', onDrop);
    return () => {
      observer.disconnect();
      container.removeEventListener('dragstart', onDragStart);
      container.removeEventListener('dragover', onDragOver);
      container.removeEventListener('drop', onDrop);
    };
}, [builderRef, pastedImages]);

  // Rich paste handler for contentEditable fields
  const handleRichPaste = (
    e: React.ClipboardEvent<HTMLDivElement>,
    field: 'question' | 'explanation' | 'option',
    index?: number
  ) => {
    e.preventDefault();

    const target = e.currentTarget;
    const imageItem = Array.from(e.clipboardData.items).find(item => item.type.startsWith('image/'));
    if (imageItem) {
      const file = imageItem.getAsFile();
      if (file) {
        handleImagePaste(file, target, field, index);
        return;
      }
    }

    const htmlData = e.clipboardData.getData('text/html');
    const textData = e.clipboardData.getData('text/plain');
    let pastedContent = '';

    if (htmlData && htmlData.trim()) {
      pastedContent = sanitizeHTML(htmlData);
    } else if (textData) {
      pastedContent = textData
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br>');
    }

    if (!pastedContent) return;

    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const temp = document.createElement('div');
      temp.innerHTML = pastedContent;
      const frag = document.createDocumentFragment();
      while (temp.firstChild) frag.appendChild(temp.firstChild);
      range.insertNode(frag);
      range.collapse(false);
    }

    syncRichFieldState(target, field, index);
    toast.success('Content pasted with formatting preserved!');
  };

  const handleRichInput = () => {
    if (!questionRichRef.current) return;
    setCurrentQuestion(prev => ({ ...prev, question: cleanEditorHTML(questionRichRef.current!) }));
  };

  // Convert text to superscript unicode
  const convertToSuperscript = (text: string): string => {
    const superscriptMap: {[key: string]: string} = {
      '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵',
      '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻',
      '=': '⁼', '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'x': 'ˣ', 'y': 'ʸ',
      'a': 'ᵃ', 'b': 'ᵇ', 'c': 'ᶜ', 'd': 'ᵈ', 'e': 'ᵉ', 'f': 'ᶠ',
      'g': 'ᵍ', 'h': 'ʰ', 'i': 'ⁱ', 'j': 'ʲ', 'k': 'ᵏ', 'l': 'ˡ',
      'm': 'ᵐ', 'o': 'ᵒ', 'p': 'ᵖ', 'r': 'ʳ', 's': 'ˢ', 't': 'ᵗ',
      'u': 'ᵘ', 'v': 'ᵛ', 'w': 'ʷ', 'z': 'ᶻ'
    };
    
    return text.split('').map(char => superscriptMap[char.toLowerCase()] || char).join('');
  };

  // Convert text to subscript unicode
  const convertToSubscript = (text: string): string => {
    const subscriptMap: {[key: string]: string} = {
      '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅',
      '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋',
      '=': '₌', '(': '₍', ')': '₎', 'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ',
      'i': 'ᵢ', 'j': 'ⱼ', 'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ',
      'o': 'ₒ', 'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ',
      'v': 'ᵥ', 'x': 'ₓ'
    };
    
    return text.split('').map(char => subscriptMap[char.toLowerCase()] || char).join('');
  };

  const insertMathSymbol = (symbol: string) => {
    if (!activeMathField) return;

    if (activeMathField.field === 'question') {
      // Insert into contentEditable question editor
      const el = questionRichRef.current;
      if (!el) return;
      el.focus();
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(document.createTextNode(symbol));
        range.collapse(false);
      } else {
        el.innerHTML += symbol;
      }
      setCurrentQuestion(prev => ({ ...prev, question: el.innerHTML }));
      return;
    }
    
    // Default: textarea/input fields
    let targetRef: React.RefObject<HTMLTextAreaElement | HTMLInputElement> | null = null;
    if (activeMathField.field === 'explanation') {
      targetRef = explanationRef;
    } else if (activeMathField.field === 'option' && typeof activeMathField.index === 'number') {
      targetRef = { current: optionRefs.current[activeMathField.index] };
    }
    if (!targetRef?.current) return;
    const target = targetRef.current;
    const start = target.selectionStart || 0;
    const end = target.selectionEnd || 0;
    const currentValue = target.value;
    const newValue = currentValue.substring(0, start) + symbol + currentValue.substring(end);
    if (activeMathField.field === 'explanation') {
      setCurrentQuestion(prev => ({ ...prev, explanation: newValue }));
    } else if (activeMathField.field === 'option' && typeof activeMathField.index === 'number') {
      const newOptions = [...currentQuestion.options];
      newOptions[activeMathField.index] = newValue;
      setCurrentQuestion(prev => ({ ...prev, options: newOptions }));
    }
    setTimeout(() => {
      target.focus();
      target.selectionStart = target.selectionEnd = start + symbol.length;
    }, 0);
  };

  // Resolve the rich-text editor that currently has focus (via activeMathField)
  const getActiveRichEditor = (): { el: HTMLDivElement; field: 'question' | 'explanation' | 'option'; index?: number } | null => {
    if (!activeMathField) return null;
    if (activeMathField.field === 'question' && questionRichRef.current) {
      return { el: questionRichRef.current, field: 'question' };
    }
    if (activeMathField.field === 'explanation' && explanationRichRef.current) {
      return { el: explanationRichRef.current, field: 'explanation' };
    }
    if (activeMathField.field === 'option' && typeof activeMathField.index === 'number') {
      const el = optionRichRefs.current[activeMathField.index];
      if (el) return { el, field: 'option', index: activeMathField.index };
    }
    return null;
  };

  const attachTableResizers = (table: HTMLTableElement) => {
    if (!table.rows.length) return;
    table.dataset.resizersAttached = 'true';
    const headerCells = Array.from(table.rows[0].cells) as HTMLTableCellElement[];
    table.style.tableLayout = 'fixed';
    table.style.width = table.style.width || '100%';

    headerCells.forEach((cell, index) => {
      if (index === headerCells.length - 1) return;
      cell.style.position = 'relative';
      const handle = document.createElement('div');
      handle.className = 'qb-table-resizer';
      handle.title = 'Drag to resize column';
      handle.contentEditable = 'false';
      handle.style.position = 'absolute';
      handle.style.top = '0';
      handle.style.right = '-4px';
      handle.style.width = '8px';
      handle.style.height = '100%';
      handle.style.cursor = 'col-resize';
      handle.style.userSelect = 'none';
      handle.style.zIndex = '5';
      handle.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startWidth = cell.getBoundingClientRect().width;
        const onMove = (moveEvent: MouseEvent) => {
          const newWidth = Math.max(48, startWidth + (moveEvent.clientX - startX));
          Array.from(table.rows).forEach((row) => {
            const targetCell = row.cells[index];
            if (targetCell) targetCell.style.width = `${newWidth}px`;
          });
        };
        const onUp = () => {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
      cell.appendChild(handle);
    });
  };

  // Insert an editable table at the cursor of the active rich-text field
  const insertTable = (rows: number, cols: number) => {
    const active = getActiveRichEditor();
    if (!active) {
      toast.error('Click inside the Question (or an Option/Explanation) text field first, then insert a table');
      return;
    }
    const { el, field, index } = active;
    el.focus();

    const wrapper = document.createElement('div');
    wrapper.style.overflowX = 'auto';
    const table = document.createElement('table');
    table.className = 'qb-table';
    table.style.borderCollapse = 'collapse';
    table.style.width = '100%';
    table.style.margin = '0.5rem 0';
    for (let r = 0; r < rows; r++) {
      const tr = document.createElement('tr');
      for (let c = 0; c < cols; c++) {
        const cell = document.createElement(r === 0 ? 'th' : 'td');
        cell.style.border = '1px solid #cbd5e1';
        cell.style.padding = '6px 10px';
        cell.style.minWidth = '48px';
        cell.innerHTML = '<br>';
        tr.appendChild(cell);
      }
      table.appendChild(tr);
    }
    attachTableResizers(table);
    wrapper.appendChild(table);
    const after = document.createElement('p');
    after.innerHTML = '<br>';

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(after);
      range.insertNode(wrapper);
      range.collapse(false);
    } else {
      el.appendChild(wrapper);
      el.appendChild(after);
    }
    syncRichFieldState(el, field, index);
    toast.success(`Inserted ${rows} × ${cols} table`);
  };
  const processHTMLForMath = (element: HTMLElement): string => {
    let result = '';
    for (const node of Array.from(element.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        result += node.textContent || '';
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        const tagName = el.tagName.toLowerCase();
        switch (tagName) {
          case 'sup': {
            const supText = el.textContent || '';
            result += convertToSuperscript(supText);
            break;
          }
          case 'sub': {
            const subText = el.textContent || '';
            result += convertToSubscript(subText);
            break;
          }
          case 'math':
          case 'mfrac':
          case 'msup':
          case 'msub':
          case 'mrow':
          case 'mi':
          case 'mn':
          case 'mo':
          case 'i':
          case 'em':
          case 'b':
          case 'strong':
          case 'span':
            result += processHTMLForMath(el);
            break;
          case 'br':
            result += '\n';
            break;
          case 'p':
          case 'div':
            result += processHTMLForMath(el) + '\n';
            break;
          default:
            result += processHTMLForMath(el);
            break;
        }
      }
    }
    return result;
  };


  const stripHTMLForValidation = (html: string): string => {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || '';
  };

  const addQuestionToTest = () => {
    // Sync from contentEditable refs before validation
    const questionHTML = questionRichRef.current ? cleanEditorHTML(questionRichRef.current) : currentQuestion.question;
    const optionsHTML = currentQuestion.options.map((opt, i) => 
      optionRichRefs.current[i] ? cleanEditorHTML(optionRichRefs.current[i]!) : opt
    );
    const explanationHTML = explanationRichRef.current ? cleanEditorHTML(explanationRichRef.current) : currentQuestion.explanation;

    if (!stripHTMLForValidation(questionHTML).trim() || 
        optionsHTML.some(opt => !stripHTMLForValidation(opt).trim())) {
      toast.error('Please fill all question and option fields');
      return;
    }

    if (editingId) {
      const updatedQuestion: Question = {
        ...currentQuestion,
        id: editingId,
        question: questionHTML,
        options: optionsHTML,
        explanation: explanationHTML,
      };
      onUpdateQuestion?.(updatedQuestion);
      setEditingId(null);
      resetBuilder();
      toast.success('Question updated!');
      return;
    }

    const normalizedQuestion: Question = {
      ...currentQuestion,
      id: Date.now().toString(),
      question: questionHTML,
      options: optionsHTML,
      explanation: explanationHTML,
    };

    onAddQuestion(normalizedQuestion);
    resetBuilder();
    toast.success('Question added to test!');
  };

  const jsonFileRef = useRef<HTMLInputElement>(null);

  const downloadJSONTemplate = () => {
    const sample = [
      {
        question: "What is 2 + 2?",
        questionImage: "",
        options: ["3", "4", "5", "6"],
        optionImages: ["", "", "", ""],
        correctAnswer: 1,
        explanation: "2 + 2 equals 4."
      },
      {
        question: "Which planet is known as the Red Planet?",
        options: ["Earth", "Mars", "Jupiter", "Venus"],
        correctAnswer: 1,
        explanation: "Mars appears red due to iron oxide on its surface."
      }
    ];
    const blob = new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'questions_template.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Shared: normalize an array of question objects (any supported format) and add them.
  // Returns counts so callers can show feedback.
  const importQuestionsFromArray = (arr: any[]): { added: number; skipped: number } => {
    let added = 0;
    let skipped = 0;
    arr.forEach((q: any, i: number) => {
      // Normalize alternate formats (e.g. question_en/question_bn, options as {A,B,C,D}, answer as letter)
      const norm: any = { ...q };

      // Question text: prefer question, else combine question_en + question_bn
      if (!norm.question) {
        const qEn = typeof q.question_en === 'string' ? q.question_en.trim() : '';
        const qBn = typeof q.question_bn === 'string' ? q.question_bn.trim() : '';
        if (qEn || qBn) {
          norm.question = [qEn, qBn].filter(Boolean).join('<br/>');
        }
      }

      // Options: support object {A,B,C,D} -> array
      if (!Array.isArray(norm.options) && norm.options && typeof norm.options === 'object') {
        const keys = ['A', 'B', 'C', 'D'];
        norm.options = keys.map((k) => String(norm.options[k] ?? norm.options[k.toLowerCase()] ?? ''));
      }

      // Answer: support letter (A/B/C/D) -> index, numeric index, or exact option text.
      // Resolve whenever the provided answer is not already a valid 0-3 index number.
      const providedAnswer = norm.correctAnswer;
      const isValidIndex =
        typeof providedAnswer === 'number' && providedAnswer >= 0 && providedAnswer <= 3;
      if (!isValidIndex) {
        const ans = providedAnswer ?? q.answer ?? q.correct ?? q.correct_answer ?? q.correctanswer;
        const opts = Array.isArray(norm.options) ? norm.options.map((o: any) => String(o ?? '').trim()) : [];
        if (typeof ans === 'string') {
          const trimmedAns = ans.trim();
          // 1) Exact match against option text (handles "4,290,673", "9000", "₹20", etc.)
          let matchIndex = opts.findIndex((opt: string) => opt === trimmedAns);
          // 2) Case-insensitive match
          if (matchIndex < 0) {
            matchIndex = opts.findIndex((opt: string) => opt.toLowerCase() === trimmedAns.toLowerCase());
          }
          if (matchIndex >= 0) {
            norm.correctAnswer = matchIndex;
          } else if (/^[A-D]$/i.test(trimmedAns)) {
            norm.correctAnswer = ['A', 'B', 'C', 'D'].indexOf(trimmedAns.toUpperCase());
          } else if (/^[0-3]$/.test(trimmedAns)) {
            norm.correctAnswer = Number(trimmedAns);
          }
        } else if (typeof ans === 'number') {
          if (ans >= 0 && ans <= 3) {
            norm.correctAnswer = ans;
          } else {
            const matchIndex = opts.findIndex((opt: string) => opt === String(ans));
            if (matchIndex >= 0) norm.correctAnswer = matchIndex;
          }
        }
      }

      // Explanation: prefer explanation, else combine explanation_en + explanation_bn
      if (!norm.explanation) {
        const eEn = typeof q.explanation_en === 'string' ? q.explanation_en.trim() : '';
        const eBn = typeof q.explanation_bn === 'string' ? q.explanation_bn.trim() : '';
        if (eEn || eBn) {
          norm.explanation = [eEn, eBn].filter(Boolean).join('<br/>');
        }
      }

      const questionText = typeof norm.question === 'string' ? norm.question.trim() : '';
      const options = Array.isArray(norm.options) ? norm.options.map((o: any) => String(o ?? '')) : [];
      const correct = Number(norm.correctAnswer);
      if (!questionText || options.length !== 4 || options.some((o: string) => !o.trim()) || isNaN(correct) || correct < 0 || correct > 3) {
        skipped++;
        console.warn(`Skipping question ${i + 1}: invalid format`);
        return;
      }
      const newQ: Question = {
        id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        question: questionText,
        questionImage: typeof norm.questionImage === 'string' ? norm.questionImage : '',
        videoUrl: typeof norm.videoUrl === 'string' ? norm.videoUrl.trim() : '',
        audioUrl: typeof norm.audioUrl === 'string' ? norm.audioUrl.trim() : '',
        options,
        optionImages: Array.isArray(norm.optionImages) && norm.optionImages.length === 4
          ? norm.optionImages.map((u: any) => String(u ?? ''))
          : ['', '', '', ''],
        correctAnswer: correct,
        explanation: typeof norm.explanation === 'string' ? norm.explanation : '',
        explanationImage: typeof norm.explanationImage === 'string' ? norm.explanationImage : '',
      };
      onAddQuestion(newQ);
      added++;
    });
    return { added, skipped };
  };

  const handleJSONImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.questions) ? parsed.questions : null);
      if (!arr) {
        toast.error('JSON must be an array of questions or an object with a "questions" array');
        return;
      }

      const { added, skipped } = importQuestionsFromArray(arr);

      if (added > 0) toast.success(`Imported ${added} question${added > 1 ? 's' : ''}${skipped ? ` (${skipped} skipped)` : ''}`);
      else toast.error('No valid questions found in the file');
    } catch (err) {
      console.error('JSON import error:', err);
      toast.error('Invalid JSON file');
    } finally {
      if (jsonFileRef.current) jsonFileRef.current.value = '';
    }
  };

  // ===== AI: Generate questions from images =====
  const aiImageInputRef = useRef<HTMLInputElement>(null);
  const [aiImages, setAiImages] = useState<{ id: string; src: string; name: string }[]>([]);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiCount, setAiCount] = useState<number>(0); // 0 = auto (extract all)
  const [aiDifficulty, setAiDifficulty] = useState<string>('medium');
  const [aiInstructions, setAiInstructions] = useState<string>('');

  const readFileAsDataURL = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleAiImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const remaining = 10 - aiImages.length;
    if (remaining <= 0) {
      toast.error('You can upload up to 10 images');
      return;
    }
    const selected = files.slice(0, remaining);
    for (const file of selected) {
      if (!file.type.startsWith('image/')) {
        toast.error(`${file.name} is not an image`);
        continue;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`${file.name} is larger than 10MB`);
        continue;
      }
      try {
        const src = await readFileAsDataURL(file);
        setAiImages((prev) => [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, src, name: file.name }]);
      } catch {
        toast.error(`Failed to read ${file.name}`);
      }
    }
    if (aiImageInputRef.current) aiImageInputRef.current.value = '';
  };

  const removeAiImage = (id: string) => setAiImages((prev) => prev.filter((p) => p.id !== id));

  const generateQuestionsFromImages = async () => {
    if (!aiImages.length) {
      toast.error('Please upload at least one image');
      return;
    }
    setAiGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke('questions-from-images', {
        body: {
          images: aiImages.map((img) => ({ url: img.src })),
          count: aiCount,
          difficulty: aiDifficulty,
          instructions: aiInstructions,
        },
      });

      if (error) {
        console.error('AI generation error:', error);
        const msg = (error as any)?.message || 'Failed to generate questions';
        toast.error(msg.includes('429') ? 'Rate limit reached. Try again shortly.' : msg.includes('402') ? 'AI credits exhausted.' : 'Failed to generate questions from images');
        return;
      }

      const questions = Array.isArray(data?.questions) ? data.questions : [];
      if (!questions.length) {
        toast.error('The AI could not create questions from these images.');
        return;
      }
      const { added, skipped } = importQuestionsFromArray(questions);
      if (added > 0) {
        toast.success(`AI added ${added} question${added > 1 ? 's' : ''}${skipped ? ` (${skipped} skipped)` : ''}`);
        setAiImages([]);
      } else {
        toast.error('No valid questions were generated.');
      }
    } catch (err) {
      console.error('AI generation exception:', err);
      toast.error('Failed to generate questions from images');
    } finally {
      setAiGenerating(false);
    }
  };


  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Dialog open={bankOpen} onOpenChange={setBankOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              <Library className="h-4 w-4 mr-2" />
              Question Bank
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>Question Bank</DialogTitle>
            </DialogHeader>
            <QuestionBankManager compact onInsert={handleInsertFromBank} />
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileJson className="h-5 w-5" />
            Import Questions from JSON
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Upload a JSON file to bulk-add questions. Each question needs <code>question</code>, <code>options</code> (4 items), <code>correctAnswer</code> (0-3), and optional <code>explanation</code>, <code>questionImage</code>, <code>videoUrl</code>, <code>audioUrl</code>, <code>optionImages</code> (URLs).
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => jsonFileRef.current?.click()}>
              <Upload className="h-4 w-4 mr-2" />
              Upload JSON
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={downloadJSONTemplate}>
              <Download className="h-4 w-4 mr-2" />
              Download Template
            </Button>
            <input
              ref={jsonFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleJSONImport}
            />
          </div>
        </CardContent>
      </Card>

      {/* AI: Generate questions from images */}
      <Card className="border-primary/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-5 w-5 text-primary" />
            Create Questions from Images (AI)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Upload photos or screenshots of question papers or study material. AI will read them and build the best possible MCQs, then add them directly to your test.
          </p>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => aiImageInputRef.current?.click()} disabled={aiGenerating}>
              <ImageIcon className="h-4 w-4 mr-2" />
              Upload Images
            </Button>
            <input
              ref={aiImageInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleAiImageSelect}
            />
            {aiImages.length > 0 && (
              <span className="text-xs text-muted-foreground self-center">{aiImages.length}/10 image(s) selected</span>
            )}
          </div>

          {aiImages.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {aiImages.map((img) => (
                <div key={img.id} className="relative">
                  <img src={img.src} alt={img.name} className="h-20 w-20 object-cover rounded-md border" />
                  <button
                    type="button"
                    onClick={() => removeAiImage(img.id)}
                    disabled={aiGenerating}
                    className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full p-0.5 shadow"
                    aria-label="Remove image"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm">Number of questions</Label>
              <Select value={String(aiCount)} onValueChange={(v) => setAiCount(Number(v))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Auto (extract all found)</SelectItem>
                  {[5, 10, 15, 20, 25, 30].map((n) => (
                    <SelectItem key={n} value={String(n)}>{n} questions</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-sm">Difficulty</Label>
              <Select value={aiDifficulty} onValueChange={setAiDifficulty}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="easy">Easy</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="hard">Hard</SelectItem>
                  <SelectItem value="mixed">Mixed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-sm">Extra instructions (optional)</Label>
            <Textarea
              value={aiInstructions}
              onChange={(e) => setAiInstructions(e.target.value)}
              placeholder="e.g. Focus on chapter 3, keep options short, include numerical problems..."
              className="min-h-[60px] resize-y"
            />
          </div>

          <Button type="button" onClick={generateQuestionsFromImages} disabled={aiGenerating || aiImages.length === 0} className="w-full sm:w-auto">
            {aiGenerating ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Generating questions...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 mr-2" />
                Generate &amp; Add Questions
              </>
            )}
          </Button>
        </CardContent>
      </Card>


      <Card ref={builderRef}>
        <div className="p-4 border-b">
          <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Label className="text-sm">Default Image Size</Label>
            <input
              type="number"
              min={5}
              max={100}
              step={5}
              value={defaultImageWidth}
              onChange={(e) => setDefaultImageWidth(parseInt(e.target.value) || 5)}
              className="w-20 rounded border px-2 py-1"
            />
            <span className="text-xs text-muted-foreground">%</span>
          </div>
        </div>
        </div>
        {editingId && (
          <div className="mx-6 mt-4 rounded-md bg-primary/10 border border-primary/30 px-3 py-2 text-sm text-primary font-medium">
            Editing question — make your changes and click "Update Enhanced Question to Test".
          </div>
        )}
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Type className="h-5 w-5" />
            Enhanced Question Builder with Images & Math
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Math Symbols Toolbar */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Calculator className="h-4 w-4" />
              Math & Science Symbols
            </Label>
            <MathSymbolToolbar 
              onSymbolInsert={insertMathSymbol}
              activeField={activeMathField?.field || null}
            />
            <p className="text-xs text-muted-foreground">
              Click on any text field below, then select a symbol. Auto-formatting converts text like "pi", "alpha", "^2", "_1" into proper symbols.
            </p>
          </div>

          {/* Insert Table */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <TableIcon className="h-4 w-4" />
              Insert Table
            </Label>
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Rows</Label>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={tableRows}
                  onChange={(e) => setTableRows(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                  className="w-20"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Columns</Label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={tableCols}
                  onChange={(e) => setTableCols(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className="w-20"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertTable(tableRows, tableCols)}
              >
                <TableIcon className="h-4 w-4 mr-1" />
                Insert Table
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Click inside the Question, an Option, or the Explanation field first, then insert a table. The first row is a header — click any cell to type.
            </p>
          </div>

          {/* Question Field with Image */}
          <div className="space-y-4">
            <Label htmlFor="question-text" className="flex items-center gap-2">
              <AlignLeft className="h-4 w-4" />
              Question
            </Label>
            
            <Tabs defaultValue="text" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="text">Text</TabsTrigger>
                <TabsTrigger value="image">Image</TabsTrigger>
              </TabsList>
              
              <TabsContent value="text" tabIndex={-1} className="space-y-2">
                <div
                  ref={questionRichRef}
                  contentEditable
                  className="rich-text-editor rich-text-content"
                  data-placeholder="Enter your question here... You can paste text, math, or images directly!"
                  onInput={handleRichInput}
                  onPaste={(e) => handleRichPaste(e, 'question')}
                  onFocus={() => setActiveMathField({field: 'question'})}
                  dangerouslySetInnerHTML={
                    !questionRichRef.current && currentQuestion.question
                      ? { __html: currentQuestion.question }
                      : undefined
                  }
                />
              </TabsContent>
              
              <TabsContent value="image" tabIndex={-1}>
                <ImageUploadField
                  label="Question Image"
                  value={currentQuestion.questionImage}
                  onChange={(imageUrl) => setCurrentQuestion(prev => ({ ...prev, questionImage: imageUrl }))}
                  onRemove={() => setCurrentQuestion(prev => ({ ...prev, questionImage: '' }))}
                  placeholder="Upload or enter URL for question image"
                />
              </TabsContent>
            </Tabs>
            {pastedImages.filter(p => p.field === 'question').length > 0 && (
              <div className="space-y-2 mt-2">
                <Label className="text-sm">Pasted Images (Question)</Label>
                <div className="flex flex-col gap-2">
                  {pastedImages.filter(p => p.field === 'question').map((p) => (
                    <div key={p.id} className="flex items-center gap-3">
                      <img src={p.src} alt="pasted" className="h-16 object-contain rounded border" style={{ width: `${p.width}%` }} />
                      <div className="flex-1">
                        <input
                          type="range"
                          min={3}
                          max={100}
                          step={1}
                          value={p.width}
                          onChange={(e) => updatePastedImageWidth(p.id, parseInt(e.target.value))}
                        />
                        <div className="flex flex-wrap items-center gap-2 mt-2">
                          <div className="flex items-center gap-2">
                            <Label className="text-xs">Layout</Label>
                            <Select
                              value={p.layout}
                              onValueChange={(value) => updatePastedImageLayout(p.id, value as PastedImage['layout'])}
                            >
                              <SelectTrigger className="h-8 w-32">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="inline">Inline (same line)</SelectItem>
                                <SelectItem value="block">Block</SelectItem>
                                <SelectItem value="horizontal-left">Horizontal Left</SelectItem>
                                <SelectItem value="horizontal-right">Horizontal Right</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => movePastedImage(p.id, 'left')}>
                            <ChevronUp className="h-4 w-4" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => movePastedImage(p.id, 'right')}>
                            <ChevronDown className="h-4 w-4" />
                          </Button>
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => removePastedImage(p.id)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Options */}
          <div className="space-y-4">
            <Label>Answer Options</Label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {currentQuestion.options.map((option, index) => (
                <div key={index} className="space-y-3 p-4 border rounded-lg">
                  <Label htmlFor={`option-${index}`} className="font-medium">
                    Option {index + 1}
                  </Label>
                  
                  <Tabs defaultValue="text" className="w-full">
                    <TabsList className="grid w-full grid-cols-2">
                      <TabsTrigger value="text">Text</TabsTrigger>
                      <TabsTrigger value="image">Image</TabsTrigger>
                    </TabsList>
                    
                    <TabsContent value="text" tabIndex={-1} className="space-y-2">
                      <div
                        ref={(el) => { optionRichRefs.current[index] = el; }}
                        contentEditable
                        className="rich-text-editor rich-text-content min-h-[40px]"
                        style={{ minHeight: '40px' }}
                        data-placeholder={`Option ${index + 1} - paste text or images directly`}
                        onBlur={(e) => {
                          const newOptions = [...currentQuestion.options];
                          newOptions[index] = e.currentTarget.innerHTML;
                          setCurrentQuestion(prev => ({ ...prev, options: newOptions }));
                        }}
                        onPaste={(e) => handleRichPaste(e, 'option', index)}
                        onFocus={() => setActiveMathField({field: 'option', index})}
                      />
                    </TabsContent>
                    
                    <TabsContent value="image" tabIndex={-1}>
                      <ImageUploadField
                        label={`Option ${index + 1} Image`}
                        value={currentQuestion.optionImages?.[index]}
                        onChange={(imageUrl) => {
                          const newImages = [...(currentQuestion.optionImages || ['', '', '', ''])];
                          newImages[index] = imageUrl;
                          setCurrentQuestion(prev => ({ ...prev, optionImages: newImages }));
                        }}
                        onRemove={() => {
                          const newImages = [...(currentQuestion.optionImages || ['', '', '', ''])];
                          newImages[index] = '';
                          setCurrentQuestion(prev => ({ ...prev, optionImages: newImages }));
                        }}
                        placeholder={`Upload or enter URL for option ${index + 1} image`}
                      />
                    </TabsContent>
                  </Tabs>
                  {pastedImages.filter(p => p.field === 'option' && p.index === index).length > 0 && (
                    <div className="mt-2 space-y-2">
                      <Label className="text-sm">Pasted Images (Option {index + 1})</Label>
                      <div className="flex flex-col gap-2">
                        {pastedImages.filter(p => p.field === 'option' && p.index === index).map((p) => (
                          <div key={p.id} className="flex items-center gap-3">
                            <img src={p.src} alt="pasted" className="h-12 object-contain rounded border" style={{ width: `${p.width}%` }} />
                            <div className="flex-1">
                              <input
                                type="range"
                                min={3}
                                max={100}
                                step={1}
                                value={p.width}
                                onChange={(e) => updatePastedImageWidth(p.id, parseInt(e.target.value))}
                              />
                              <div className="flex flex-wrap gap-2 mt-2">
                                <div className="flex items-center gap-2">
                                  <Label className="text-xs">Layout</Label>
                                  <Select
                                    value={p.layout}
                                    onValueChange={(value) => updatePastedImageLayout(p.id, value as PastedImage['layout'])}
                                  >
                                    <SelectTrigger className="h-8 w-28">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="inline">Inline (same line)</SelectItem>
                                      <SelectItem value="block">Block</SelectItem>
                                      <SelectItem value="horizontal-left">Horizontal Left</SelectItem>
                                      <SelectItem value="horizontal-right">Horizontal Right</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                <Button size="sm" variant="outline" onClick={() => movePastedImage(p.id, 'left')}>
                                  <ChevronUp className="h-4 w-4" />
                                </Button>
                                <Button size="sm" variant="outline" onClick={() => movePastedImage(p.id, 'right')}>
                                  <ChevronDown className="h-4 w-4" />
                                </Button>
                                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => removePastedImage(p.id)}>
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Correct Answer */}
          <div className="space-y-2">
            <Label htmlFor="correct-answer">Correct Answer</Label>
            <Select 
              value={currentQuestion.correctAnswer.toString()} 
              onValueChange={(value) => setCurrentQuestion(prev => ({ ...prev, correctAnswer: parseInt(value) }))}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select correct option" />
              </SelectTrigger>
              <SelectContent>
                {currentQuestion.options.map((option, index) => (
                  <SelectItem key={index} value={index.toString()}>
                    Option {index + 1}: {option || `Option ${index + 1}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-3 rounded-lg border border-dashed p-3">
            <Label>Question media (optional)</Label>
            <div className="space-y-2">
              <Label htmlFor="question-video-url" className="flex items-center gap-2 text-sm"><Video className="h-4 w-4" />YouTube video link</Label>
              <Input id="question-video-url" type="url" value={currentQuestion.videoUrl || ''} onChange={(event) => setCurrentQuestion((question) => ({ ...question, videoUrl: event.target.value }))} placeholder="https://www.youtube.com/watch?v=..." />
              <p className="text-xs text-muted-foreground">The video will be embedded above the answer options.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="question-audio-file" className="flex items-center gap-2 text-sm"><Music2 className="h-4 w-4" />Upload audio (MP3, M4A, WAV, OGG; up to 50 MB)</Label>
              <Input id="question-audio-file" type="file" accept="audio/*" disabled={audioUploading} onChange={(event) => { void handleAudioUpload(event.target.files?.[0]); event.currentTarget.value = ''; }} />
              {audioUploading && <p className="text-xs text-muted-foreground">Uploading audio…</p>}
              {currentQuestion.audioUrl && <div className="flex items-center gap-2"><audio controls preload="none" src={currentQuestion.audioUrl} className="w-full" /><Button type="button" variant="ghost" size="sm" onClick={() => setCurrentQuestion((question) => ({ ...question, audioUrl: '' }))}>Remove</Button></div>}
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-dashed p-3">
            <Label htmlFor="lesson-plan-category">Lesson-plan category (optional)</Label>
            <Input id="lesson-plan-category" value={currentQuestion.lessonPlanCategory || ''} onChange={(event) => setCurrentQuestion((question) => ({ ...question, lessonPlanCategory: event.target.value }))} placeholder="e.g. Fractions – application, Algebra – equations" />
            <p className="text-xs text-muted-foreground">Used to create a category-wise performance table in the answer sheet. Leave blank if this question does not need curriculum mapping.</p>
          </div>

          {/* Explanation Field with Image */}
          <div className="space-y-4">
            <Label htmlFor="explanation">Explanation (Optional)</Label>
            
            <Tabs defaultValue="text" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="text">Text</TabsTrigger>
                <TabsTrigger value="image">Image</TabsTrigger>
              </TabsList>
              
              <TabsContent value="text" tabIndex={-1} className="space-y-2">
                <div
                  ref={explanationRichRef}
                  contentEditable
                  className="rich-text-editor rich-text-content min-h-[80px]"
                  data-placeholder="Explain why this is the correct answer... Paste text or images directly!"
                  onBlur={(e) => setCurrentQuestion(prev => ({ ...prev, explanation: e.currentTarget.innerHTML }))}
                  onPaste={(e) => handleRichPaste(e, 'explanation')}
                  onFocus={() => setActiveMathField({field: 'explanation'})}
                />
              </TabsContent>
              
              <TabsContent value="image" tabIndex={-1}>
                <ImageUploadField
                  label="Explanation Image"
                  value={currentQuestion.explanationImage}
                  onChange={(imageUrl) => setCurrentQuestion(prev => ({ ...prev, explanationImage: imageUrl }))}
                  onRemove={() => setCurrentQuestion(prev => ({ ...prev, explanationImage: '' }))}
                  placeholder="Upload or enter URL for explanation image"
                />
              </TabsContent>
            </Tabs>
            {pastedImages.filter(p => p.field === 'explanation').length > 0 && (
              <div className="space-y-2 mt-2">
                <Label className="text-sm">Pasted Images (Explanation)</Label>
                <div className="flex flex-col gap-2">
                  {pastedImages.filter(p => p.field === 'explanation').map((p) => (
                    <div key={p.id} className="flex items-center gap-3">
                      <img src={p.src} alt="pasted" className="h-16 object-contain rounded border" style={{ width: `${p.width}%` }} />
                      <div className="flex-1">
                        <input
                          type="range"
                          min={3}
                          max={100}
                          step={1}
                          value={p.width}
                          onChange={(e) => updatePastedImageWidth(p.id, parseInt(e.target.value))}
                        />
                        <div className="flex gap-2 mt-2">
                          <Button size="sm" variant="outline" onClick={() => movePastedImage(p.id, 'left')}>
                            <ChevronUp className="h-4 w-4" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => movePastedImage(p.id, 'right')}>
                            <ChevronDown className="h-4 w-4" />
                          </Button>
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => removePastedImage(p.id)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <Button onClick={addQuestionToTest} className="flex-1">
              {editingId ? (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Update Enhanced Question to Test
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4 mr-2" />
                  Add Enhanced Question to Test
                </>
              )}
            </Button>
            {editingId && (
              <Button variant="outline" onClick={cancelEditing}>
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Questions Preview - Enhanced */}
      {existingQuestions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Questions Added ({existingQuestions.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {existingQuestions.map((question, index) => {
              const isEditing = editingId === question.id;
              return (
              <Card key={question.id} className={`border-l-4 ${isEditing ? 'border-l-primary ring-2 ring-primary/40' : 'border-l-primary'}`}>

                <CardContent className="pt-4">
                  <div className="flex justify-between items-start gap-4">
                    <div className="space-y-3 flex-1">
                      <div className="flex items-start gap-2">
                        <Badge variant="secondary" className="text-xs font-mono">
                          Q{index + 1}
                        </Badge>
                        <div className="space-y-2 flex-1">
                          <RichTextDisplay content={question.question} className="font-medium leading-relaxed" as="div" />
                          {question.questionImage && (
                            <img 
                              src={question.questionImage} 
                              alt="Question" 
                              className="max-w-xs rounded border" 
                            />
                          )}
                        </div>
                      </div>

                      <div className="space-y-2 ml-6">

                        {question.options.map((option, optIndex) => (
                          <div key={optIndex} className={`p-2 rounded ${
                            Number(question.correctAnswer) === optIndex 
                              ? 'bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800' 
                              : 'bg-muted/50'
                          }`}>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-medium">
                                {String.fromCharCode(65 + optIndex)}:
                              </span>
                              <RichTextDisplay 
                                content={option} 
                                className={Number(question.correctAnswer) === optIndex ? 'font-medium text-green-700 dark:text-green-300' : ''} 
                              />
                              {Number(question.correctAnswer) === optIndex && (
                                <span className="text-green-600 font-bold">✓</span>
                              )}
                            </div>
                            {question.optionImages?.[optIndex] && (
                              <img 
                                src={question.optionImages[optIndex]} 
                                alt={`Option ${optIndex + 1}`} 
                                className="max-w-32 mt-1 rounded border ml-4" 
                              />
                            )}
                          </div>
                        ))}
                      </div>

                      
                      {(question.explanation || question.explanationImage) && (
                        <div className="ml-6 p-3 bg-blue-50 dark:bg-blue-950/20 rounded-md space-y-2">
                          {question.explanation && (
                            <div className="text-sm text-blue-800 dark:text-blue-200">
                              <strong className="text-blue-900 dark:text-blue-100">Explanation:</strong>{' '}
                              <RichTextDisplay content={question.explanation} />
                            </div>
                          )}
                          {question.explanationImage && (
                            <img 
                              src={question.explanationImage} 
                              alt="Explanation" 
                              className="max-w-xs rounded border" 
                            />
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col gap-2">
                      {onUpdateQuestion && (
                        <Button
                          variant={isEditing ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => startEditing(question)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        title="Save to Question Bank"
                        onClick={() => handleSaveToBank(question)}
                      >
                        <BookmarkPlus className="h-4 w-4" />
                      </Button>

                      {onRemoveQuestion && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onRemoveQuestion(question.id)}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>

                  </div>
                </CardContent>
              </Card>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
};
