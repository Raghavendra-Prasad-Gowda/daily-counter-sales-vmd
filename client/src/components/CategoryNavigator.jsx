import React, { useState, useEffect } from 'react';
import { ChevronDown, ChevronUp, Hash } from 'lucide-react';
import clsx from 'clsx';

const CategoryNavigator = ({ categories, activeCategory }) => {
    const [isExpanded, setIsExpanded] = useState(true);

    const scrollToCategory = (categoryName) => {
        const element = document.getElementById(`category-${categoryName}`);
        if (element) {
            const yOffset = -20; // Offset for better visibility
            const y = element.getBoundingClientRect().top + window.pageYOffset + yOffset;
            window.scrollTo({ top: y, behavior: 'smooth' });
        }
    };

    return (
        <div className="bg-white rounded-xl shadow-lg border border-gray-200 sticky top-6 overflow-hidden">
            {/* Header */}
            <div
                className="bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-3 flex items-center justify-between cursor-pointer"
                onClick={() => setIsExpanded(!isExpanded)}
            >
                <div className="flex items-center gap-2">
                    <Hash className="w-5 h-5 text-white" />
                    <h3 className="text-white font-semibold text-sm">Categories</h3>
                    <span className="bg-white/20 text-white text-xs px-2 py-0.5 rounded-full">
                        {categories.length}
                    </span>
                </div>
                {isExpanded ? (
                    <ChevronUp className="w-4 h-4 text-white" />
                ) : (
                    <ChevronDown className="w-4 h-4 text-white" />
                )}
            </div>

            {/* Category List */}
            {isExpanded && (
                <div className="max-h-[calc(100vh-180px)] overflow-y-auto p-2">
                    <div className="space-y-1">
                        {categories.map((category) => {
                            const isActive = activeCategory === category.name;
                            return (
                                <button
                                    key={category.name}
                                    onClick={() => scrollToCategory(category.name)}
                                    className={clsx(
                                        "w-full text-left px-3 py-2.5 rounded-lg transition-all duration-200 group",
                                        isActive
                                            ? "bg-blue-50 border-l-4 border-blue-600"
                                            : "hover:bg-gray-50 border-l-4 border-transparent"
                                    )}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className={clsx(
                                            "text-sm font-medium",
                                            isActive ? "text-blue-700" : "text-gray-700 group-hover:text-gray-900"
                                        )}>
                                            {category.name}
                                        </span>
                                        <span className={clsx(
                                            "text-xs px-2 py-0.5 rounded-full",
                                            isActive
                                                ? "bg-blue-100 text-blue-700"
                                                : "bg-gray-100 text-gray-600 group-hover:bg-gray-200"
                                        )}>
                                            {category.count}
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

export default CategoryNavigator;
