"use client";
import { motion } from "framer-motion";
import { X } from "lucide-react";

export default function Modal({ title, onClose, children, side = false }: { title: string; onClose: () => void; children: React.ReactNode; side?: boolean }) {
  return (
    <div className={`fixed inset-0 z-40 flex bg-black/60 backdrop-blur-sm ${side ? "justify-end" : "items-center justify-center p-4"}`} onClick={onClose}>
      <motion.div initial={{ opacity: 0, x: side ? 60 : 0, y: side ? 0 : 20 }} animate={{ opacity: 1, x: 0, y: 0 }} role="dialog" aria-label={title}
        className={`glass !bg-[#0a1020] overflow-y-auto ${side ? "h-full w-full max-w-md !rounded-none" : "max-h-[85vh] w-full max-w-xl"}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">{title}</h2><button className="btn" aria-label="Close" onClick={onClose}><X className="size-4" /></button></div>
        {children}
      </motion.div>
    </div>
  );
}
